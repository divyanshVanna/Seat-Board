"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export function NavLinks({ links }: { links: { href: string; label: string; badge?: number }[] }) {
  const path = usePathname();
  return (
    <nav className="flex items-center gap-1">
      {links.map((l) => {
        const active =
          l.href === "/" ? path === "/" : path.startsWith(l.href) || (l.href === "/analytics" && path.startsWith("/people"));
        return (
          <Link
            key={l.href}
            href={l.href}
            className={cn(
              "relative flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
              active ? "bg-zinc-900/[0.05] text-zinc-900" : "text-zinc-500 hover:text-zinc-900",
            )}
          >
            {l.label}
            {l.badge ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold text-white">
                {l.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
