import { z } from "zod";
import { LimitHits, recordActivity, SessionInfo, TokenTotals } from "@/lib/analytics-ingest";
import { AccountEmail, ClientVersion, onOtherAccount, OrgInfo, recordClient, resolveReport } from "@/lib/claude-account";
import { prisma } from "@/lib/db";
import { HOOK_KEY_PREFIX, hashHookKey } from "@/lib/hook-key";

const Body = z.object({
  /** STOP = Claude finished a reply (sent to report tokens; counts as activity, not as a prompt) */
  kind: z.enum(["SESSION_START", "PROMPT", "SESSION_END", "STOP"]),
  /** Email of the Claude account Claude Code is signed in to (from ~/.claude.json). Absent in old scripts. */
  account: AccountEmail,
  /** Analytics (newer scripts): hashed session id + where it runs, cumulative session tokens, limit-hit events */
  session: SessionInfo,
  tokens: TokenTotals,
  limitHits: LimitHits,
  /** Claude org from ~/.claude.json, and the laptop script version (newer scripts) */
  org: OrgInfo,
  v: ClientVersion,
});

/**
 * Setup check (used by the "set it up for me" prompt): with the same key, returns what the board
 * has received from this laptop. Read-only; only data about the key's owner.
 */
export async function GET(req: Request) {
  const authz = req.headers.get("authorization") ?? "";
  const key = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  if (!key.startsWith(HOOK_KEY_PREFIX)) return Response.json({ ok: false, error: "missing or malformed key" }, { status: 401 });

  const me = await prisma.user.findUnique({ where: { hookKeyHash: hashHookKey(key) } });
  if (!me) return Response.json({ ok: false, error: "unknown key (regenerate it on the Setup page)" }, { status: 401 });

  return Response.json(
    {
      ok: true,
      name: me.name,
      email: me.email,
      /** Latest activity ping that came from this laptop's key and was recorded on its own account */
      lastPingAt: me.lastPingAt,
      lastPingKind: me.lastPingKind,
      limitsReportedAt: me.usageReportedAt,
      /** Claude account this laptop's Claude Code was last signed in to */
      claudeAccount: me.claudeAccountEmail,
      claudeAccountSeenAt: me.claudeAccountSeenAt,
      onOtherAccount: onOtherAccount(me),
      claudeOrg: me.claudeOrgName,
      scriptVersion: me.scriptVersion,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

/** PROMPT pings are throttled so the events table only gets ~1 row per 5 minutes of activity. */
const PROMPT_LOG_EVERY_MS = 5 * 60_000;

/**
 * Called by the Claude Code hook script on each dev machine.
 * Receives ONLY an event kind, the signed-in Claude account's email, and the personal Seat Board key.
 * No Claude credentials ever reach this server.
 *
 * Activity is recorded on the person who owns that Claude account (whose seat is being used),
 * with the sender remembered as `lastReporter`. Unknown accounts stay on the sender and are listed for admins.
 */
export async function POST(req: Request) {
  const authz = req.headers.get("authorization") ?? "";
  const key = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  if (!key.startsWith(HOOK_KEY_PREFIX)) return new Response("unauthorized", { status: 401 });

  const reporter = await prisma.user.findUnique({ where: { hookKeyHash: hashHookKey(key) } });
  if (!reporter) return new Response("unauthorized", { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("bad request", { status: 400 });
  const { kind, account, session, tokens, limitHits, org, v } = parsed.data;
  const now = new Date();
  // Org is recorded from limit reports only (that's what tells us where the numbers come from); here just the version
  void org;
  await recordClient(reporter, undefined, v).catch(() => {});

  const resolved = await resolveReport(reporter, account, now);
  const target = resolved.target ?? reporter;

  let log = kind !== "STOP";
  if (kind === "PROMPT") {
    const last = await prisma.presenceEvent.findFirst({
      where: { userId: target.id },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    log = !last || now.getTime() - last.createdAt.getTime() > PROMPT_LOG_EVERY_MS;
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: target.id },
      data: { lastPingAt: now, lastPingKind: kind === "STOP" ? "PROMPT" : kind, lastReporterId: reporter.id },
    }),
    ...(log && kind !== "STOP" ? [prisma.presenceEvent.create({ data: { userId: target.id, kind, createdAt: now } })] : []),
  ]);

  // Analytics never block or fail the ping
  await recordActivity({ targetId: target.id, reporterId: reporter.id, kind, session, tokens, limitHits, now }).catch((err) =>
    console.error("[analytics] activity", err),
  );

  return new Response(null, { status: 204 });
}
