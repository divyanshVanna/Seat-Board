import { auth, currentUser as clerkCurrentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { prisma } from "./db";
import { RequestError } from "./requests";

const include = { heldSeat: true, homeSeat: true } as const;

const allowedDomain = () => process.env.ALLOWED_EMAIL_DOMAIN?.trim().toLowerCase() || null;
const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
/** Only people an admin has added (or ADMIN_EMAILS) may use the board. */
const inviteOnly = () => process.env.INVITE_ONLY !== "0";

type Linked = NonNullable<Awaited<ReturnType<typeof findByClerkId>>>;
export type Access =
  | { status: "signed-out" }
  | { status: "denied"; email: string | null; reason: string }
  | { status: "ok"; user: Linked };

const findByClerkId = (clerkId: string) => prisma.user.findUnique({ where: { clerkId }, include });

/**
 * Maps the Clerk session to a Seat Board user.
 * First sign-in: reads the verified primary email from Clerk, checks the domain / invite list,
 * and links the Clerk id to the member row (matched by email). Later requests are a single DB lookup.
 * Cached per request so the nav and the page share one lookup.
 */
export const getAccess = cache(async (): Promise<Access> => {
  const { userId } = await auth();
  if (!userId) return { status: "signed-out" };

  const linked = await findByClerkId(userId);
  if (linked) return { status: "ok", user: linked };

  const cu = await clerkCurrentUser();
  const primary = cu?.primaryEmailAddress;
  const email = primary?.emailAddress?.toLowerCase() ?? null;
  if (!cu || !email) return { status: "denied", email, reason: "Your account has no email address." };
  if (primary?.verification?.status !== "verified") {
    return { status: "denied", email, reason: "Please verify your email address first." };
  }

  const domain = allowedDomain();
  if (domain && !email.endsWith(`@${domain}`)) {
    return { status: "denied", email, reason: `Only @${domain} accounts can use Seat Board.` };
  }

  const isAdmin = adminEmails().includes(email);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing && inviteOnly() && !isAdmin) {
    return { status: "denied", email, reason: "You haven't been added to Seat Board yet. Ask an admin to add your email." };
  }
  if (existing?.clerkId && existing.clerkId !== userId) {
    return { status: "denied", email, reason: "This email is already linked to another sign-in. Ask an admin to reset it." };
  }

  const name = [cu.firstName, cu.lastName].filter(Boolean).join(" ") || null;
  const image = cu.hasImage ? cu.imageUrl : null;
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, clerkId: userId, name, image, role: isAdmin ? "ADMIN" : "MEMBER" },
    update: {
      clerkId: userId,
      image: image ?? undefined,
      // keep names admins typed in; fill only when missing
      ...(existing?.name ? {} : { name }),
      ...(isAdmin ? { role: "ADMIN" } : {}),
    },
    include,
  });
  return { status: "ok", user };
});

export async function currentUser() {
  const access = await getAccess();
  return access.status === "ok" ? access.user : null;
}

export type CurrentUser = Linked;

/** For pages: signed-out → sign-in page, not allowed → no-access page. */
export async function requireUser() {
  const access = await getAccess();
  if (access.status === "signed-out") redirect("/signin");
  if (access.status === "denied") redirect("/no-access");
  return access.user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/");
  return user;
}

/** For server actions: throws a friendly error instead of redirecting. */
export async function actionUser(opts: { admin?: boolean } = {}) {
  const user = await currentUser();
  if (!user) throw new RequestError("Your session expired. Please sign in again.");
  if (opts.admin && user.role !== "ADMIN") throw new RequestError("Admins only.");
  return user;
}
