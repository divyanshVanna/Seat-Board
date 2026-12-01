import { z } from "zod";
import { prisma } from "@/lib/db";
import { HOOK_KEY_PREFIX, hashHookKey } from "@/lib/hook-key";

const Body = z.object({ kind: z.enum(["SESSION_START", "PROMPT", "SESSION_END"]) });

/** PROMPT pings are throttled so the events table only gets ~1 row per 5 minutes of activity. */
const PROMPT_LOG_EVERY_MS = 5 * 60_000;

/**
 * Called by the Claude Code hook script on each dev machine.
 * Receives ONLY an event kind + the personal Seat Board key. No Claude credentials ever reach this server.
 */
export async function POST(req: Request) {
  const authz = req.headers.get("authorization") ?? "";
  const key = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  if (!key.startsWith(HOOK_KEY_PREFIX)) return new Response("unauthorized", { status: 401 });

  const user = await prisma.user.findUnique({ where: { hookKeyHash: hashHookKey(key) } });
  if (!user) return new Response("unauthorized", { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("bad request", { status: 400 });
  const { kind } = parsed.data;
  const now = new Date();

  let log = true;
  if (kind === "PROMPT") {
    const last = await prisma.presenceEvent.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    log = !last || now.getTime() - last.createdAt.getTime() > PROMPT_LOG_EVERY_MS;
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { lastPingAt: now, lastPingKind: kind } }),
    ...(log ? [prisma.presenceEvent.create({ data: { userId: user.id, kind, createdAt: now } })] : []),
  ]);

  return new Response(null, { status: 204 });
}
