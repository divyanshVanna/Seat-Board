/**
 * Local demo only: 30 days of fake analytics for the @demo.local team, so /analytics and /people pages have
 * something to show. Never run against production.
 *   npx tsx --env-file=.env prisma/demo-analytics.ts
 */
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const HOUR = 3_600_000;

// rough work style per person: [weekday start hour IST, length h, prompts/hour, weekend chance, vscode share, model mix]
const STYLE: Record<string, [number, number, number, number, number, string]> = {
  aarav: [10, 9, 9, 0.3, 0.2, "opus"],
  priya: [11, 7, 6, 0.1, 0.8, "sonnet"],
  rohan: [14, 3, 3, 0, 0.5, "sonnet"],
  ishita: [9, 10, 11, 0.5, 0.4, "opus"],
  kabir: [12, 2, 2, 0, 0.6, "haiku"],
  neha: [13, 8, 5, 0.2, 0.9, "opus"],
  vikram: [16, 5, 4, 0.4, 0.3, "sonnet"],
  meera: [11, 4, 3, 0, 0.7, "sonnet"],
};

function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

async function main() {
  const users = await prisma.user.findMany({ where: { email: { endsWith: "@demo.local" } } });
  const ids = users.map((u) => u.id);
  await prisma.$transaction([
    prisma.activityHour.deleteMany({ where: { userId: { in: ids } } }),
    prisma.claudeSession.deleteMany({ where: { userId: { in: ids } } }),
    prisma.usageSnapshot.deleteMany({ where: { userId: { in: ids } } }),
    prisma.limitHit.deleteMany({ where: { userId: { in: ids } } }),
  ]);

  const now = Date.now();
  for (const u of users) {
    const key = u.email.split("@")[0];
    const st = STYLE[key];
    if (!st) continue;
    const [start, len, rate, weekend, vs, model] = st;
    const rnd = rand(key.length * 97 + key.charCodeAt(0));
    const hours: { hour: Date; prompts: number; cli: number; vs: number; out: number; tok: number }[] = [];
    for (let d = 29; d >= 0; d--) {
      const day = new Date(now - d * 24 * HOUR);
      const ist = new Date(day.getTime() + 5.5 * HOUR);
      const dow = ist.getUTCDay(); // 0 Sun
      if ((dow === 0 || dow === 6) && rnd() > weekend) continue;
      if (rnd() < 0.12) continue; // day off
      const istMidnightUtc = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 5.5 * HOUR;
      const s = start + Math.floor(rnd() * 2) - 1;
      const l = Math.max(1, len + Math.floor(rnd() * 3) - 1);
      let sessionStart: Date | null = null;
      let sessionPrompts = 0;
      let sessionOut = 0;
      let sessionTok = 0;
      for (let h = s; h < s + l; h++) {
        const at = new Date(istMidnightUtc + h * HOUR);
        if (at.getTime() > now) break;
        at.setUTCMinutes(0, 0, 0);
        const prompts = Math.max(0, Math.round(rate * (0.4 + rnd() * 1.2)));
        if (!prompts) continue;
        const v = Math.round(prompts * vs);
        const out = prompts * (800 + Math.floor(rnd() * 1500));
        const tok = out * (60 + Math.floor(rnd() * 80));
        hours.push({ hour: at, prompts, cli: prompts - v, vs: v, out, tok });
        sessionStart ??= at;
        sessionPrompts += prompts;
        sessionOut += out;
        sessionTok += tok;
      }
      if (sessionStart) {
        await prisma.claudeSession.create({
          data: {
            id: createHash("sha256").update(`demo-${u.id}-${d}`).digest("hex").slice(0, 32),
            userId: u.id,
            reporterId: u.id,
            source: rnd() < vs ? "vscode" : "cli",
            startedAt: sessionStart,
            lastAt: new Date(sessionStart.getTime() + l * HOUR * 0.8),
            endedAt: new Date(sessionStart.getTime() + l * HOUR * 0.8),
            prompts: sessionPrompts,
            inputTokens: sessionTok * 0.02,
            outputTokens: sessionOut,
            cacheReadTokens: sessionTok * 0.9,
            cacheWriteTokens: sessionTok * 0.08,
            models: { [`claude-${model}-5-5`]: { in: sessionTok * 0.02, out: sessionOut * 0.85, cacheRead: sessionTok * 0.9, cacheWrite: sessionTok * 0.08 }, "claude-haiku-5-5": { in: 1000, out: sessionOut * 0.15, cacheRead: 0, cacheWrite: 0 } },
          },
        });
      }
    }
    for (const h of hours) {
      await prisma.activityHour.create({
        data: {
          userId: u.id,
          hour: h.hour,
          prompts: h.prompts,
          cliPrompts: h.cli,
          vscodePrompts: h.vs,
          sessions: 0,
          inputTokens: h.tok * 0.02,
          outputTokens: h.out,
          cacheReadTokens: h.tok * 0.9,
          cacheWriteTokens: h.tok * 0.08,
        },
      });
    }
    // limit readings every ~30 min of the last 7 days, following activity
    const weekStart = now - 4 * 24 * HOUR;
    let week = 0;
    for (let t = now - 7 * 24 * HOUR; t <= now; t += 30 * 60_000) {
      if (t < weekStart) continue;
      const active = hours.some((h) => Math.abs(h.hour.getTime() - t) < HOUR);
      if (!active) continue;
      week = Math.min(100, week + rate * 0.12);
      const fiveStart = Math.floor((t - weekStart) / (5 * HOUR)) * 5 * HOUR + weekStart;
      const five = Math.min(100, ((t - fiveStart) / (5 * HOUR)) * rate * 9);
      await prisma.usageSnapshot.create({
        data: {
          userId: u.id,
          reporterId: u.id,
          at: new Date(t),
          source: rnd() < 0.5 ? "refresh" : "statusline",
          fiveHourUsedPct: five,
          fiveHourResetsAt: new Date(fiveStart + 5 * HOUR),
          weekUsedPct: week,
          weekResetsAt: new Date(weekStart + 7 * 24 * HOUR),
        },
      });
      if (five >= 100) {
        await prisma.limitHit.upsert({
          where: { userId_window_resetsAt: { userId: u.id, window: "five_hour", resetsAt: new Date(fiveStart + 5 * HOUR) } },
          create: { userId: u.id, window: "five_hour", hitAt: new Date(t), resetsAt: new Date(fiveStart + 5 * HOUR) },
          update: {},
        });
      }
    }
    console.log(`${key}: ${hours.length} active hours`);
  }
}

main().finally(() => prisma.$disconnect());
