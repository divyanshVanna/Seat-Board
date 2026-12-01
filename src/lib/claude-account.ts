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
