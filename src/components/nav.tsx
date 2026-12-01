import { LogOut } from "lucide-react";
import { SignOutButton } from "@clerk/nextjs";
import { prisma } from "@/lib/db";
import { OWNER_ACTIONABLE, ADMIN_TASK_STATUSES } from "@/lib/requests";
import { currentUser } from "@/lib/session";
import { displayName } from "@/lib/format";
import { Avatar, Logo } from "./ui";
import { NavLinks } from "./nav-links";

export async function Nav() {
  const user = await currentUser();
  if (!user) return null;

  const isAdmin = user.role === "ADMIN";
  const [incoming, adminTasks] = await Promise.all([
    prisma.seatRequest.count({ where: { ownerId: user.id, status: { in: OWNER_ACTIONABLE } } }),
    isAdmin ? prisma.seatRequest.count({ where: { status: { in: ADMIN_TASK_STATUSES } } }) : Promise.resolve(0),
  ]);

  const links = [
    { href: "/", label: "Board" },
    { href: "/requests", label: "Requests", badge: incoming },
    { href: "/analytics", label: "Analytics" },
    { href: "/setup", label: "Setup" },
    ...(isAdmin ? [{ href: "/admin", label: "Admin", badge: adminTasks }] : []),
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-950/5 bg-white/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6 lg:px-8">
        <Logo />
        <NavLinks links={links} />
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <div className="text-[13px] font-medium leading-tight text-zinc-900">{displayName(user)}</div>
            <div className="text-xs leading-tight text-zinc-500">{user.heldSeat?.label ?? "No seat"}</div>
          </div>
          <Avatar user={user} size="sm" />
          <SignOutButton redirectUrl="/signin">
            <button
              className="grid size-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
              title="Sign out"
            >
              <LogOut className="size-4" />
            </button>
          </SignOutButton>
        </div>
      </div>
    </header>
  );
}
