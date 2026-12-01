import { config } from "./config";
import { prisma } from "./db";

/**
 * Read side of analytics. Times are bucketed in the team's timezone (config.timezone, IST by default).
 * "Tokens" = everything Claude processed for the person (input + output + cache reads/writes);
 * "output tokens" = what Claude wrote. Both are counted on the laptop from session transcripts.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: config.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

/** Local (team timezone) day key, weekday (Mon=0) and hour for a UTC instant. */
export function local(d: Date) {
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    dow: DOW.indexOf(p.weekday as (typeof DOW)[number]),
    hour: Number(p.hour) % 24,
  };
}

/** The last `n` local day keys, oldest first, ending today. */
export function lastDays(n: number, now = new Date()) {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(local(new Date(now.getTime() - i * DAY)).day);
  return [...new Set(out)];
}

export const dayLabel = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d));
};

type HourRow = {
  userId: string;
  hour: Date;
  prompts: number;
  cliPrompts: number;
  vscodePrompts: number;
  sessions: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

const tokensOf = (h: Pick<HourRow, "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens">) =>
  h.inputTokens + h.outputTokens + h.cacheReadTokens + h.cacheWriteTokens;

export interface Daily {
  day: string;
  prompts: number;
  sessions: number;
  activeHours: number;
  tokens: number;
  outputTokens: number;
}

function dailySeries(hours: HourRow[], days: string[]): Daily[] {
  const map = new Map(days.map((d) => [d, { day: d, prompts: 0, sessions: 0, activeHours: 0, tokens: 0, outputTokens: 0 }]));
  for (const h of hours) {
    const row = map.get(local(h.hour).day);
    if (!row) continue;
    row.prompts += h.prompts;
    row.sessions += h.sessions;
    row.tokens += tokensOf(h);
    row.outputTokens += h.outputTokens;
    if (h.prompts > 0 || h.outputTokens > 0) row.activeHours += 1;
  }
  return [...map.values()];
}

/** 7 × 24 grid (Mon..Sun × 0..23 local) of prompts. */
function heatmap(hours: HourRow[]) {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const h of hours) {
    const { dow, hour } = local(h.hour);
    if (dow >= 0) grid[dow][hour] += h.prompts;
  }
  return grid;
}

function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** When a limit at `usedPct` that started `windowMs` before `resetsAt` will run out at the current pace. */
function projectWindow(usedPct: number | null, resetsAt: Date | null, windowMs: number, now: Date) {
  if (usedPct === null || !resetsAt || resetsAt <= now) return null;
  const start = resetsAt.getTime() - windowMs;
  const elapsed = now.getTime() - start;
  if (elapsed <= 0) return null;
  if (usedPct >= 100) return { runsOutAt: now, beforeReset: true, ratePerHour: null };
  const ratePerHour = (usedPct / elapsed) * HOUR;
  if (ratePerHour <= 0) return { runsOutAt: null, beforeReset: false, ratePerHour: 0 };
  const runsOutAt = new Date(now.getTime() + ((100 - usedPct) / ratePerHour) * HOUR);
  return { runsOutAt, beforeReset: runsOutAt < resetsAt, ratePerHour };
}

type ModelTotals = Record<string, { in: number; out: number; cacheRead: number; cacheWrite: number }>;

export function modelFamily(model: string) {
  const m = model.toLowerCase();
  if (m.includes("opus")) return "Opus";
  if (m.includes("sonnet")) return "Sonnet";
  if (m.includes("haiku")) return "Haiku";
  return "Other";
}

// ── One person ───────────────────────────────────────────────

export async function personAnalytics(userId: string, now = new Date()) {
  const since30 = new Date(now.getTime() - 30 * DAY);
  const since28 = new Date(now.getTime() - 28 * DAY);
  const since7 = new Date(now.getTime() - 7 * DAY);

  const [user, hours, snapshots, sessions, borrowedSessions, hits, requests] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, include: { heldSeat: true, homeSeat: true, lastReporter: true } }),
    prisma.activityHour.findMany({ where: { userId, hour: { gte: since30 } }, orderBy: { hour: "asc" } }),
    prisma.usageSnapshot.findMany({ where: { userId, at: { gte: since7 } }, orderBy: { at: "asc" } }),
    prisma.claudeSession.findMany({ where: { userId, lastAt: { gte: since30 } }, include: { reporter: true }, orderBy: { startedAt: "desc" } }),
    prisma.claudeSession.findMany({
      where: { reporterId: userId, userId: { not: userId }, lastAt: { gte: since30 } },
      include: { user: true },
      orderBy: { startedAt: "desc" },
    }),
    prisma.limitHit.findMany({ where: { userId, hitAt: { gte: since30 } }, orderBy: { hitAt: "desc" } }),
    prisma.seatRequest.findMany({
      where: { OR: [{ requesterId: userId }, { ownerId: userId }], createdAt: { gte: new Date(now.getTime() - 90 * DAY) } },
      include: { seat: true, requester: true, owner: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!user) return null;

  const days30 = lastDays(30, now);
  const daily = dailySeries(hours, days30);
  const last7Keys = new Set(lastDays(7, now));
  const d7 = daily.filter((d) => last7Keys.has(d.day));
  const sum = (rows: Daily[], k: keyof Omit<Daily, "day">) => rows.reduce((a, r) => a + r[k], 0);
  const activeDays = (rows: Daily[]) => rows.filter((r) => r.prompts > 0 || r.outputTokens > 0).length;

  // first / last active hour per active day (local)
  const byDay = new Map<string, number[]>();
  for (const h of hours) {
    if (!(h.prompts > 0 || h.outputTokens > 0)) continue;
    const { day, hour } = local(h.hour);
    (byDay.get(day) ?? byDay.set(day, []).get(day)!).push(hour);
  }
  const firstHours = [...byDay.values()].map((hs) => Math.min(...hs));
  const lastHours = [...byDay.values()].map((hs) => Math.max(...hs));

  const grid = heatmap(hours.filter((h) => h.hour >= since28));
  let busiest = { dow: -1, hour: -1, prompts: 0 };
  grid.forEach((row, dow) => row.forEach((p, hour) => p > busiest.prompts && (busiest = { dow, hour, prompts: p })));
  const busiestDay = grid.map((r) => r.reduce((a, b) => a + b, 0)).reduce((best, v, i, arr) => (v > arr[best] ? i : best), 0);

  // sessions
  const worked = sessions.filter((s) => s.prompts > 0);
  const durations = worked.map((s) => Math.min(s.lastAt.getTime() - s.startedAt.getTime(), 12 * HOUR) / 60_000);
  const avgSessionMin = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

  // where
  const cli = hours.reduce((a, h) => a + h.cliPrompts, 0);
  const vscode = hours.reduce((a, h) => a + h.vscodePrompts, 0);
  const other = Math.max(0, hours.reduce((a, h) => a + h.prompts, 0) - cli - vscode);

  // models (by output tokens, from sessions active in the last 30 days)
  const models = new Map<string, { out: number; total: number }>();
  for (const s of sessions) {
    for (const [model, t] of Object.entries((s.models ?? {}) as ModelTotals)) {
      const fam = modelFamily(model);
      const cur = models.get(fam) ?? { out: 0, total: 0 };
      cur.out += t.out;
      cur.total += t.in + t.out + t.cacheRead + t.cacheWrite;
      models.set(fam, cur);
    }
  }

  const projection = {
    fiveHour: projectWindow(user.fiveHourUsedPct, user.fiveHourResetsAt, 5 * HOUR, now),
    week: projectWindow(user.weekUsedPct, user.weekResetsAt, 7 * DAY, now),
  };

  // Hours blocked: time from each hit until its reset (capped at now)
  const blockedHours = hits.reduce((a, h) => a + Math.max(0, Math.min(h.resetsAt.getTime(), now.getTime()) - h.hitAt.getTime()), 0) / HOUR;

  return {
    user,
    daily,
    totals: {
      prompts7: sum(d7, "prompts"),
      prompts30: sum(daily, "prompts"),
      sessions7: sum(d7, "sessions"),
      sessions30: sum(daily, "sessions"),
      tokens7: sum(d7, "tokens"),
      tokens30: sum(daily, "tokens"),
      output7: sum(d7, "outputTokens"),
      output30: sum(daily, "outputTokens"),
      activeDays7: activeDays(d7),
      activeDays30: activeDays(daily),
      activeHours7: sum(d7, "activeHours"),
      avgPromptsPerActiveDay: activeDays(daily) ? Math.round(sum(daily, "prompts") / activeDays(daily)) : 0,
    },
    pattern: {
      grid,
      busiest: busiest.prompts ? busiest : null,
      busiestDay: grid.flat().some(Boolean) ? busiestDay : null,
      typicalStart: median(firstHours),
      typicalEnd: median(lastHours),
      avgSessionMin,
    },
    where: { cli, vscode, other },
    models: [...models.entries()].map(([family, v]) => ({ family, ...v })).sort((a, b) => b.out - a.out),
    limits: {
      series: snapshots.map((s) => ({ at: s.at, five: s.fiveHourUsedPct, week: s.weekUsedPct })),
      projection,
      hits,
      hits7: hits.filter((h) => h.hitAt >= since7).length,
      blockedHours: Math.round(blockedHours * 10) / 10,
    },
    sessions: sessions.slice(0, 15),
    accounts: {
      /** someone else's laptop ran this person's Claude account */
      othersOnMine: sessions.filter((s) => s.reporterId && s.reporterId !== userId),
      /** this person's laptop ran someone else's Claude account */
      mineOnOthers: borrowedSessions,
    },
    requests,
  };
}

export type PersonAnalytics = NonNullable<Awaited<ReturnType<typeof personAnalytics>>>;

// ── Whole team ────────────────────────────────────────────────

export async function teamAnalytics(now = new Date()) {
  const since30 = new Date(now.getTime() - 30 * DAY);
  const [users, hours, hits, seats] = await Promise.all([
    prisma.user.findMany({ include: { heldSeat: true } }),
    prisma.activityHour.findMany({ where: { hour: { gte: since30 } } }),
    prisma.limitHit.findMany({ where: { hitAt: { gte: since30 } } }),
    prisma.seat.findMany({ include: { holder: true } }),
  ]);

  const days30 = lastDays(30, now);
  const keys7 = new Set(lastDays(7, now));
  const keys14 = new Set(lastDays(14, now));

  const byUser = new Map<string, HourRow[]>();
  for (const h of hours) (byUser.get(h.userId) ?? byUser.set(h.userId, []).get(h.userId)!).push(h);

  const rows = users.map((u) => {
    const daily = dailySeries(byUser.get(u.id) ?? [], days30);
    const in7 = daily.filter((d) => keys7.has(d.day));
    const in14 = daily.filter((d) => keys14.has(d.day));
    const uh = byUser.get(u.id) ?? [];
    const cli = uh.reduce((a, h) => a + h.cliPrompts, 0);
    const vs = uh.reduce((a, h) => a + h.vscodePrompts, 0);
    return {
      user: u,
      prompts7: in7.reduce((a, d) => a + d.prompts, 0),
      prompts30: daily.reduce((a, d) => a + d.prompts, 0),
      tokens7: in7.reduce((a, d) => a + d.tokens, 0),
      output7: in7.reduce((a, d) => a + d.outputTokens, 0),
      activeDays14: in14.filter((d) => d.prompts > 0 || d.outputTokens > 0).length,
      activeHours7: in7.reduce((a, d) => a + d.activeHours, 0),
      hits30: hits.filter((h) => h.userId === u.id).length,
      weekUsed: u.weekUsedPct,
      vscodeShare: cli + vs ? Math.round((vs / (cli + vs)) * 100) : null,
      spark: daily.slice(-14).map((d) => d.prompts),
    };
  });

  const teamDaily = dailySeries(hours, days30);
  const grid = heatmap(hours.filter((h) => h.hour >= new Date(now.getTime() - 28 * DAY)));

  const seatRows = seats
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    .map((s) => {
      const r = s.holder ? rows.find((x) => x.user.id === s.holder!.id) : null;
      return { seat: s, activeDays14: r?.activeDays14 ?? 0, prompts7: r?.prompts7 ?? 0, hits30: r?.hits30 ?? 0 };
    });

  return { rows, teamDaily, grid, seatRows, hits30: hits.length };
}

/** Monday–Sunday summary of the previous local week, for the weekly digest. */
export async function weeklyDigest(now = new Date()) {
  const today = local(now);
  const minute = Number(new Intl.DateTimeFormat("en-GB", { timeZone: config.timezone, minute: "2-digit" }).format(now));
  // Start of this local week: Monday 00:00 in the team's timezone (handles :30 offsets like IST)
  const thisWeekStart = new Date(now.getTime() - today.dow * DAY - today.hour * HOUR - minute * 60_000);
  thisWeekStart.setUTCSeconds(0, 0);
  const from = new Date(thisWeekStart.getTime() - 7 * DAY);
  const to = thisWeekStart;

  const [hours, hits, users, seats] = await Promise.all([
    prisma.activityHour.findMany({ where: { hour: { gte: from, lt: to } } }),
    prisma.limitHit.findMany({ where: { hitAt: { gte: from, lt: to } }, include: { user: true } }),
    prisma.user.findMany(),
    prisma.seat.findMany({ include: { holder: true } }),
  ]);
  const perUser = new Map<string, { prompts: number; tokens: number; days: Set<string> }>();
  for (const h of hours) {
    const cur = perUser.get(h.userId) ?? { prompts: 0, tokens: 0, days: new Set<string>() };
    cur.prompts += h.prompts;
    cur.tokens += tokensOf(h);
    if (h.prompts > 0 || h.outputTokens > 0) cur.days.add(local(h.hour).day);
    perUser.set(h.userId, cur);
  }
  const name = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? (u.name ?? u.email.split("@")[0]) : "someone";
  };
  const top = [...perUser.entries()].sort((a, b) => b[1].prompts - a[1].prompts).slice(0, 3);
  const idleSeats = seats.filter((s) => s.holder && !(perUser.get(s.holder.id)?.days.size ?? 0));
  return {
    from,
    to,
    prompts: [...perUser.values()].reduce((a, v) => a + v.prompts, 0),
    tokens: [...perUser.values()].reduce((a, v) => a + v.tokens, 0),
    activePeople: [...perUser.values()].filter((v) => v.days.size > 0).length,
    top: top.map(([id, v]) => ({ name: name(id), prompts: v.prompts, days: v.days.size })),
    hits: hits.map((h) => ({ name: h.user.name ?? h.user.email, window: h.window, at: h.hitAt })),
    idleSeats: idleSeats.map((s) => ({ seat: s.label, holder: s.holder!.name ?? s.holder!.email })),
  };
}

export function formatTokens(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`;
  return String(Math.round(n));
}

export const hourLabel = (h: number) => (h === 0 ? "12 am" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`);
