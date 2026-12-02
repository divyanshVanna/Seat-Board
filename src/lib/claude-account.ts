import type { User } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db";

/**
 * Activity and limits belong to the Claude ACCOUNT that produced them, not to whoever's
 * Seat Board key sent them. The laptop scripts read only the signed-in account's email from
 * ~/.claude.json (never a token). Here we map that email to a person.
 */

export const AccountEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email())
  .nullable()
  .optional()
  .catch(null);

/** The Claude account email a person is expected to use. */
export const expectedClaudeEmail = (u: Pick<User, "email" | "claudeEmail">) => (u.claudeEmail ?? u.email).toLowerCase();

/** Claude Code on this person's laptop is signed in to someone else's (or an unknown) account. */
export function onOtherAccount(u: Pick<User, "email" | "claudeEmail" | "claudeAccountEmail">) {
  return Boolean(u.claudeAccountEmail && u.claudeAccountEmail !== expectedClaudeEmail(u));
}

export function findAccountOwner(email: string) {
  return prisma.user.findFirst({
    where: { OR: [{ claudeEmail: email }, { email, claudeEmail: null }] },
  });
}

export type Resolved =
  /** Report attributed to this person (the account owner, or the reporter for old scripts). */
  | { target: User; unknown: false }
  /** The account isn't on Seat Board. Activity stays with the reporter; limits are dropped. */
  | { target: null; unknown: true };

/**
 * Records which account the reporter's laptop is on, and returns who the report belongs to.
 * `account` is null for old scripts or API-key logins: then we fall back to the key owner.
 */
export async function resolveReport(reporter: User, account: string | null | undefined, now: Date): Promise<Resolved> {
  if (!account) return { target: reporter, unknown: false };

  if (reporter.claudeAccountEmail !== account || !reporter.claudeAccountSeenAt || now.getTime() - reporter.claudeAccountSeenAt.getTime() > 60_000) {
    await prisma.user.update({
      where: { id: reporter.id },
      data: { claudeAccountEmail: account, claudeAccountSeenAt: now },
    });
  }

  if (account === expectedClaudeEmail(reporter)) return { target: reporter, unknown: false };

  const owner = await findAccountOwner(account);
  if (owner) return { target: owner, unknown: false };

  await prisma.unknownClaudeAccount.upsert({
    where: { email: account },
    create: { email: account, reporterId: reporter.id, seenAt: now },
    update: { reporterId: reporter.id, seenAt: now },
  });
  return { target: null, unknown: true };
}

// ── Organization + script version ─────────────────────────────

/** Claude organization the laptop is signed in to: from ~/.claude.json (hooks/status line) or `claude auth status` (refresher). */
export const OrgInfo = z
  .object({ id: z.string().min(1).max(64), name: z.string().max(120).optional() })
  .optional()
  .catch(undefined);

/** Version string the laptop scripts send (e.g. "2026.12.2"). Absent = older scripts. */
export const ClientVersion = z.string().max(20).optional().catch(undefined);

/** Newest laptop script version. Bump together with SCRIPT_VERSION in public/seat-*.mjs. */
export const LATEST_SCRIPTS = "2026.12.2";

/** Remember which org and script version this person's laptop reported (only writes when something changed). */
export async function recordClient(
  reporter: User,
  org: z.infer<typeof OrgInfo>,
  version: z.infer<typeof ClientVersion>,
) {
  const data: Partial<Pick<User, "claudeOrgId" | "claudeOrgName" | "scriptVersion">> = {};
  if (org && (org.id !== reporter.claudeOrgId || (org.name ?? null) !== reporter.claudeOrgName)) {
    data.claudeOrgId = org.id;
    data.claudeOrgName = org.name ?? null;
  }
  if (version && version !== reporter.scriptVersion) data.scriptVersion = version;
  if (Object.keys(data).length) await prisma.user.update({ where: { id: reporter.id }, data });
}

/** The team's Claude org = the one most laptops report (null until someone reports one). */
export function teamOrg(users: Pick<User, "claudeOrgId" | "claudeOrgName">[]) {
  const counts = new Map<string, { n: number; name: string | null }>();
  for (const u of users) {
    if (!u.claudeOrgId) continue;
    const c = counts.get(u.claudeOrgId) ?? { n: 0, name: u.claudeOrgName };
    c.n += 1;
    counts.set(u.claudeOrgId, c);
  }
  const best = [...counts.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  return best ? { id: best[0], name: best[1].name } : null;
}

/** This person's laptop runs Claude Code in a different org than the team (e.g. a personal plan with the same email). */
export const onOtherOrg = (u: Pick<User, "claudeOrgId">, team: { id: string } | null) =>
  Boolean(team && u.claudeOrgId && u.claudeOrgId !== team.id);

export const scriptsOutdated = (u: Pick<User, "hookKeyHash" | "scriptVersion">) =>
  Boolean(u.hookKeyHash && u.scriptVersion !== LATEST_SCRIPTS);
