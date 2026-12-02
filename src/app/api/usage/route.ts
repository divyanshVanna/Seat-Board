import { z } from "zod";
import { recordUsage } from "@/lib/analytics-ingest";
import { AccountEmail, ClientVersion, OrgInfo, recordClient, resolveReport, teamOrg } from "@/lib/claude-account";
import { prisma } from "@/lib/db";
import { HOOK_KEY_PREFIX, hashHookKey } from "@/lib/hook-key";

const Window = z
  .object({
    usedPct: z.number().min(0).max(1000),
    /** Claude Code sends epoch seconds; accept ms too just in case. */
    resetsAt: z.number().positive().nullable().optional(),
  })
  .nullable()
  .optional();

const Body = z.object({
  fiveHour: Window,
  sevenDay: Window,
  /** Email of the Claude account these limits belong to. Absent in old scripts. */
  account: AccountEmail,
  /** Claude org the numbers came from (refresher: from `claude auth status`). Absent in old scripts. */
  org: OrgInfo,
  /** Who measured it: the status line (after a terminal reply) or the background refresher */
  source: z.enum(["statusline", "refresh"]).optional().catch(undefined),
  v: ClientVersion,
});

const toDate = (n: number | null | undefined) => (n ? new Date(n > 1e12 ? n : n * 1000) : null);

/** Same limit window if the reset times are within 2 minutes (sources round differently). */
const SAME_WINDOW_MS = 120_000;

/**
 * Usage only goes UP inside one window, and windows only move forward. So a reading that is lower than
 * what we have for the same window, or that belongs to an older window, is a stale report (e.g. an idle
 * terminal's status line repeating its last numbers) and is ignored.
 */
function mergeWindow(
  stored: { pct: number | null; resetsAt: Date | null },
  incoming: { usedPct: number; resetsAt: Date | null } | null | undefined,
) {
  if (!incoming) return null;
  if (stored.pct === null || !stored.resetsAt || !incoming.resetsAt) return incoming;
  const diff = incoming.resetsAt.getTime() - stored.resetsAt.getTime();
  if (diff < -SAME_WINDOW_MS) return null; // older window
  if (Math.abs(diff) <= SAME_WINDOW_MS && incoming.usedPct < stored.pct - 0.5) return null; // went down → stale
  return incoming;
}

/**
 * Called by the status line script and the background refresher on each dev machine.
 * Receives ONLY the 5-hour / weekly used % and reset times, plus the Claude account email + org they belong to.
 * Limits are stored on the person who owns that Claude account, whoever's laptop sent them.
 */
export async function POST(req: Request) {
  const authz = req.headers.get("authorization") ?? "";
  const key = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  if (!key.startsWith(HOOK_KEY_PREFIX)) return new Response("unauthorized", { status: 401 });

  const reporter = await prisma.user.findUnique({ where: { hookKeyHash: hashHookKey(key) } });
  if (!reporter) return new Response("unauthorized", { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("bad request", { status: 400 });
  const { fiveHour, sevenDay, account, org, source, v } = parsed.data;
  const now = new Date();

  await recordClient(reporter, org, v).catch(() => {});
  const resolved = await resolveReport(reporter, account, now);
  if (!resolved.target || (!fiveHour && !sevenDay)) return new Response(null, { status: 204 });

  // Numbers from a different Claude org than the rest of the team (same email, other plan) are a
  // different limit pool: don't show them on the card. The org mismatch is flagged on the board.
  if (org) {
    const others = await prisma.user.findMany({
      where: { id: { not: reporter.id }, claudeOrgId: { not: null } },
      select: { claudeOrgId: true, claudeOrgName: true },
    });
    const team = teamOrg(others);
    if (team && team.id !== org.id) return new Response(null, { status: 204 });
  }

  const target = resolved.target;
  const five = mergeWindow(
    { pct: target.fiveHourUsedPct, resetsAt: target.fiveHourResetsAt },
    fiveHour ? { usedPct: fiveHour.usedPct, resetsAt: toDate(fiveHour.resetsAt) } : null,
  );
  const week = mergeWindow(
    { pct: target.weekUsedPct, resetsAt: target.weekResetsAt },
    sevenDay ? { usedPct: sevenDay.usedPct, resetsAt: toDate(sevenDay.resetsAt) } : null,
  );
  if (!five && !week) return new Response(null, { status: 204 }); // stale report, nothing new

  await prisma.user.update({
    where: { id: target.id },
    data: {
      usageReportedAt: now,
      lastReporterId: reporter.id,
      ...(five ? { fiveHourUsedPct: five.usedPct, fiveHourResetsAt: five.resetsAt } : {}),
      ...(week ? { weekUsedPct: week.usedPct, weekResetsAt: week.resetsAt } : {}),
    },
  });

  await recordUsage({
    targetId: target.id,
    reporterId: reporter.id,
    source: source ?? "statusline",
    fiveHour: five ?? (target.fiveHourUsedPct !== null ? { usedPct: target.fiveHourUsedPct, resetsAt: target.fiveHourResetsAt } : null),
    sevenDay: week ?? (target.weekUsedPct !== null ? { usedPct: target.weekUsedPct, resetsAt: target.weekResetsAt } : null),
    now,
  }).catch((err) => console.error("[analytics] usage", err));
  return new Response(null, { status: 204 });
}
