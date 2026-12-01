import { z } from "zod";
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

const Body = z.object({ fiveHour: Window, sevenDay: Window });

const toDate = (n: number | null | undefined) => (n ? new Date(n > 1e12 ? n : n * 1000) : null);

/**
 * Called by the status line script (seat-status.mjs) on each dev machine.
 * Receives ONLY the 5-hour / weekly used % and reset times from Claude Code's `rate_limits`.
 */
export async function POST(req: Request) {
  const authz = req.headers.get("authorization") ?? "";
  const key = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  if (!key.startsWith(HOOK_KEY_PREFIX)) return new Response("unauthorized", { status: 401 });

  const user = await prisma.user.findUnique({ where: { hookKeyHash: hashHookKey(key) }, select: { id: true } });
  if (!user) return new Response("unauthorized", { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("bad request", { status: 400 });
  const { fiveHour, sevenDay } = parsed.data;
  if (!fiveHour && !sevenDay) return new Response(null, { status: 204 });

  await prisma.user.update({
    where: { id: user.id },
    data: {
      usageReportedAt: new Date(),
      ...(fiveHour ? { fiveHourUsedPct: fiveHour.usedPct, fiveHourResetsAt: toDate(fiveHour.resetsAt) } : {}),
      ...(sevenDay ? { weekUsedPct: sevenDay.usedPct, weekResetsAt: toDate(sevenDay.resetsAt) } : {}),
    },
  });
  return new Response(null, { status: 204 });
}
