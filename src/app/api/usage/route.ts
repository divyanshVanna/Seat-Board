import { z } from "zod";
import { recordUsage } from "@/lib/analytics-ingest";
import { AccountEmail, resolveReport } from "@/lib/claude-account";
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
  /** Email of the Claude account these limits belong to (from ~/.claude.json). Absent in old scripts. */
  account: AccountEmail,
  /** Who measured it: the status line (after a terminal reply) or the background refresher */
  source: z.enum(["statusline", "refresh"]).optional().catch(undefined),
});

const toDate = (n: number | null | undefined) => (n ? new Date(n > 1e12 ? n : n * 1000) : null);

/**
 * Called by the status line script (seat-status.mjs) on each dev machine.
 * Receives ONLY the 5-hour / weekly used % and reset times from Claude Code's `rate_limits`,
 * plus the email of the Claude account they belong to.
 *
 * Limits are stored on the person who owns that Claude account, whoever's laptop sent them.
 * Limits of an account that isn't on Seat Board are dropped (the account is listed for admins).
 */
export async function POST(req: Request) {
  const authz = req.headers.get("authorization") ?? "";
  const key = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  if (!key.startsWith(HOOK_KEY_PREFIX)) return new Response("unauthorized", { status: 401 });

  const reporter = await prisma.user.findUnique({ where: { hookKeyHash: hashHookKey(key) } });
  if (!reporter) return new Response("unauthorized", { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("bad request", { status: 400 });
  const { fiveHour, sevenDay, account, source } = parsed.data;
  const now = new Date();

  const resolved = await resolveReport(reporter, account, now);
  if (!resolved.target || (!fiveHour && !sevenDay)) return new Response(null, { status: 204 });

  await prisma.user.update({
    where: { id: resolved.target.id },
    data: {
      usageReportedAt: now,
      lastReporterId: reporter.id,
      ...(fiveHour ? { fiveHourUsedPct: fiveHour.usedPct, fiveHourResetsAt: toDate(fiveHour.resetsAt) } : {}),
      ...(sevenDay ? { weekUsedPct: sevenDay.usedPct, weekResetsAt: toDate(sevenDay.resetsAt) } : {}),
    },
  });

  await recordUsage({
    targetId: resolved.target.id,
    reporterId: reporter.id,
    source: source ?? "statusline",
    fiveHour: fiveHour ? { usedPct: fiveHour.usedPct, resetsAt: toDate(fiveHour.resetsAt) } : null,
    sevenDay: sevenDay ? { usedPct: sevenDay.usedPct, resetsAt: toDate(sevenDay.resetsAt) } : null,
    now,
  }).catch((err) => console.error("[analytics] usage", err));
  return new Response(null, { status: 204 });
}
