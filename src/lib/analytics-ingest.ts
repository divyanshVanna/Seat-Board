import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db";

/**
 * Writes the analytics rows that the laptop scripts feed:
 *   ActivityHour  – every prompt / session / token, bucketed per person per UTC hour
 *   ClaudeSession – one row per Claude Code session (cumulative tokens, models, prompts)
 *   UsageSnapshot – each 5-hour / weekly limit reading (kept 90 days)
 *   LimitHit      – a limit window that ran out
 * Everything is stored on the Claude ACCOUNT owner (`target`), with the sender as `reporter`.
 */

const n = z.number().finite().min(0).max(1e12);
const TokenSet = z.object({ in: n, out: n, cacheRead: n, cacheWrite: n });
export type TokenSet = z.infer<typeof TokenSet>;

export const SessionInfo = z
  .object({
    /** sha256 of Claude's session id (the id itself never leaves the laptop) */
    id: z.string().regex(/^[a-f0-9]{16,64}$/),
    source: z.enum(["cli", "vscode", "other"]),
  })
  .optional()
  .catch(undefined);

export const TokenTotals = TokenSet.extend({
  byModel: z.record(z.string().max(80), TokenSet).optional(),
})
  .optional()
  .catch(undefined);

export const LimitHits = z
  .array(z.object({ window: z.enum(["five_hour", "seven_day"]), resetsAt: z.number().positive() }))
  .max(20)
  .optional()
  .catch(undefined);

export const hourOf = (d: Date) => {
  const h = new Date(d);
  h.setUTCMinutes(0, 0, 0);
  return h;
};

const toDate = (sec: number) => new Date(sec > 1e12 ? sec : sec * 1000);

type Bump = Partial<Record<"prompts" | "cliPrompts" | "vscodePrompts" | "sessions", number>> &
  Partial<Record<"inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens", number>>;

async function bumpHour(userId: string, at: Date, bump: Bump) {
  const entries = Object.entries(bump).filter(([, v]) => v && v > 0) as [keyof Bump, number][];
  if (!entries.length) return;
  const hour = hourOf(at);
  await prisma.activityHour.upsert({
    where: { userId_hour: { userId, hour } },
    create: { userId, hour, ...Object.fromEntries(entries) },
    update: Object.fromEntries(entries.map(([k, v]) => [k, { increment: v }])),
  });
}

/**
 * Called for every hook ping. Counts the prompt / session in its hour, keeps the session row current,
 * and turns cumulative session token totals into per-hour deltas.
 */
export async function recordActivity(args: {
  targetId: string;
  reporterId: string;
  kind: "SESSION_START" | "PROMPT" | "SESSION_END" | "STOP";
  session?: z.infer<typeof SessionInfo>;
  tokens?: z.infer<typeof TokenTotals>;
  limitHits?: z.infer<typeof LimitHits>;
  now: Date;
}) {
  const { targetId, reporterId, kind, session, tokens, limitHits, now } = args;
  const source = session?.source ?? "other";
  const bump: Bump = {};
  if (kind === "PROMPT") {
    bump.prompts = 1;
    if (source === "cli") bump.cliPrompts = 1;
    if (source === "vscode") bump.vscodePrompts = 1;
  }

  if (session) {
    const existing = await prisma.claudeSession.findUnique({ where: { id: session.id } });
    if (!existing) {
      bump.sessions = 1;
      await prisma.claudeSession.create({
        data: {
          id: session.id,
          userId: targetId,
          reporterId,
          source,
          startedAt: now,
          lastAt: now,
          prompts: kind === "PROMPT" ? 1 : 0,
          endedAt: kind === "SESSION_END" ? now : null,
          ...(tokens ? tokenCols(tokens) : {}),
          ...(tokens?.byModel ? { models: tokens.byModel as Prisma.InputJsonValue } : {}),
        },
      });
      if (tokens) addTokens(bump, tokens);
    } else {
      // Totals are cumulative for the session: what's new since the last report goes into this hour.
      if (tokens) {
        addTokens(bump, {
          in: tokens.in - existing.inputTokens,
          out: tokens.out - existing.outputTokens,
          cacheRead: tokens.cacheRead - existing.cacheReadTokens,
          cacheWrite: tokens.cacheWrite - existing.cacheWriteTokens,
        });
      }
      await prisma.claudeSession.update({
        where: { id: session.id },
        data: {
          lastAt: now,
          ...(kind === "PROMPT" ? { prompts: { increment: 1 } } : {}),
          ...(kind === "SESSION_END" ? { endedAt: now } : {}),
          ...(tokens
            ? {
                inputTokens: Math.max(existing.inputTokens, tokens.in),
                outputTokens: Math.max(existing.outputTokens, tokens.out),
                cacheReadTokens: Math.max(existing.cacheReadTokens, tokens.cacheRead),
                cacheWriteTokens: Math.max(existing.cacheWriteTokens, tokens.cacheWrite),
              }
            : {}),
          ...(tokens?.byModel ? { models: tokens.byModel as Prisma.InputJsonValue } : {}),
        },
      });
    }
  } else if (kind === "SESSION_START") {
    bump.sessions = 1; // old scripts: no session id
  }

  await bumpHour(targetId, now, bump);
  if (limitHits?.length) await recordLimitHits(targetId, limitHits.map((h) => ({ window: h.window, resetsAt: toDate(h.resetsAt) })), now);
}

const tokenCols = (t: TokenSet) => ({
  inputTokens: t.in,
  outputTokens: t.out,
  cacheReadTokens: t.cacheRead,
  cacheWriteTokens: t.cacheWrite,
});

function addTokens(bump: Bump, t: TokenSet) {
  bump.inputTokens = Math.max(0, t.in);
  bump.outputTokens = Math.max(0, t.out);
  bump.cacheReadTokens = Math.max(0, t.cacheRead);
  bump.cacheWriteTokens = Math.max(0, t.cacheWrite);
}

export async function recordLimitHits(userId: string, hits: { window: string; resetsAt: Date }[], now: Date) {
  for (const h of hits) {
    // Round to the minute so the same window reported by different sources dedupes
    const resetsAt = new Date(Math.round(h.resetsAt.getTime() / 60_000) * 60_000);
    await prisma.limitHit.upsert({
      where: { userId_window_resetsAt: { userId, window: h.window, resetsAt } },
      create: { userId, window: h.window, resetsAt, hitAt: now },
      update: {},
    });
  }
}

/** Store one limit reading (skips exact repeats within a minute), and log a hit when a window is used up. */
export async function recordUsage(args: {
  targetId: string;
  reporterId: string;
  source: "statusline" | "refresh";
  fiveHour?: { usedPct: number; resetsAt: Date | null } | null;
  sevenDay?: { usedPct: number; resetsAt: Date | null } | null;
  now: Date;
}) {
  const { targetId, reporterId, source, fiveHour, sevenDay, now } = args;
  const last = await prisma.usageSnapshot.findFirst({ where: { userId: targetId }, orderBy: { at: "desc" } });
  const same =
    last &&
    now.getTime() - last.at.getTime() < 60_000 &&
    Math.round(last.fiveHourUsedPct ?? -1) === Math.round(fiveHour?.usedPct ?? -1) &&
    Math.round(last.weekUsedPct ?? -1) === Math.round(sevenDay?.usedPct ?? -1);
  if (!same) {
    await prisma.usageSnapshot.create({
      data: {
        userId: targetId,
        reporterId,
        source,
        at: now,
        fiveHourUsedPct: fiveHour?.usedPct ?? null,
        fiveHourResetsAt: fiveHour?.resetsAt ?? null,
        weekUsedPct: sevenDay?.usedPct ?? null,
        weekResetsAt: sevenDay?.resetsAt ?? null,
      },
    });
  }
  const hits: { window: string; resetsAt: Date }[] = [];
  if (fiveHour && fiveHour.usedPct >= 100 && fiveHour.resetsAt) hits.push({ window: "five_hour", resetsAt: fiveHour.resetsAt });
  if (sevenDay && sevenDay.usedPct >= 100 && sevenDay.resetsAt) hits.push({ window: "seven_day", resetsAt: sevenDay.resetsAt });
  if (hits.length) await recordLimitHits(targetId, hits, now);
}

/** Retention: raw limit readings for 90 days. Hourly activity, sessions and limit hits are kept. */
export async function pruneAnalytics(now = new Date()) {
  const { count } = await prisma.usageSnapshot.deleteMany({ where: { at: { lt: new Date(now.getTime() - 90 * 86_400_000) } } });
  return count;
}
