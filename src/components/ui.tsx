import { Armchair } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { RequestStatus } from "@prisma/client";
import { cn } from "@/lib/cn";
import { displayName, timeAgo } from "@/lib/format";
import type { Presence } from "@/lib/presence";
import { formatReset, limitTone, type LimitWindow, type Usage } from "@/lib/usage";

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-8 place-items-center rounded-[10px] bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm shadow-brand-600/30 ring-1 ring-inset ring-white/20">
        <Armchair className="size-[18px]" strokeWidth={2.2} />
      </div>
      <span className="text-[15px] font-semibold tracking-tight">Seat Board</span>
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-2xl bg-white shadow-sm shadow-zinc-950/[0.03] ring-1 ring-zinc-950/[0.06]", className)}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 sm:text-[28px]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-[15px] text-zinc-500">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function SectionTitle({ title, description, count }: { title: string; description?: string; count?: number }) {
  return (
    <div className="mb-4 mt-12 first:mt-0">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900">
        {title}
        {count !== undefined ? (
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-500">{count}</span>
        ) : null}
      </h2>
      {description ? <p className="mt-0.5 text-sm text-zinc-500">{description}</p> : null}
    </div>
  );
}

const AVATAR_GRADIENTS = [
  "from-violet-500 to-indigo-600",
  "from-sky-500 to-blue-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-rose-500 to-pink-600",
  "from-fuchsia-500 to-purple-600",
  "from-cyan-500 to-sky-600",
  "from-lime-500 to-green-600",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function Avatar({
  user,
  size = "md",
  className,
}: {
  user: { name: string | null; email: string; image?: string | null };
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const dims = { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-12 text-base" }[size];
  const initials = displayName(user)
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  if (user.image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.image}
        alt=""
        referrerPolicy="no-referrer"
        className={cn(dims, "shrink-0 rounded-full object-cover ring-2 ring-white", className)}
      />
    );
  }
  return (
    <div
      className={cn(
        dims,
        "grid shrink-0 place-items-center rounded-full bg-gradient-to-br font-semibold text-white ring-2 ring-white",
        AVATAR_GRADIENTS[hash(user.email) % AVATAR_GRADIENTS.length],
        className,
      )}
    >
      {initials}
    </div>
  );
}

type Tone = "green" | "blue" | "amber" | "zinc" | "rose" | "violet";
const TONES: Record<Tone, { pill: string; dot: string }> = {
  green: { pill: "bg-emerald-50 text-emerald-700 ring-emerald-600/15", dot: "bg-emerald-500" },
  blue: { pill: "bg-sky-50 text-sky-700 ring-sky-600/15", dot: "bg-sky-500" },
  amber: { pill: "bg-amber-50 text-amber-800 ring-amber-600/20", dot: "bg-amber-500" },
  zinc: { pill: "bg-zinc-100 text-zinc-600 ring-zinc-500/15", dot: "bg-zinc-400" },
  rose: { pill: "bg-rose-50 text-rose-700 ring-rose-600/15", dot: "bg-rose-500" },
  violet: { pill: "bg-brand-50 text-brand-700 ring-brand-600/15", dot: "bg-brand-500" },
};

export function Badge({
  tone = "zinc",
  dot,
  pulse,
  children,
  className,
}: {
  tone?: Tone;
  dot?: boolean;
  pulse?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        t.pill,
        className,
      )}
    >
      {dot ? (
        <span className="relative flex size-1.5">
          {pulse ? <span className={cn("absolute inset-0 animate-ping rounded-full opacity-60", t.dot)} /> : null}
          <span className={cn("relative size-1.5 rounded-full", t.dot)} />
        </span>
      ) : null}
      {children}
    </span>
  );
}

export function PresenceBadge({ presence }: { presence: Presence }) {
  switch (presence.state) {
    case "active":
      return (
        <Badge tone="green" dot pulse>
          Active now
        </Badge>
      );
    case "recent":
      return (
        <Badge tone="blue" dot>
          Used today
        </Badge>
      );
    case "idle":
      return (
        <Badge tone="amber" dot>
          Idle {presence.idleDays}d
        </Badge>
      );
    default:
      return (
        <Badge tone="zinc" dot>
          Not connected
        </Badge>
      );
  }
}

const STATUS_LABEL: Record<RequestStatus, { label: string; tone: Tone }> = {
  PENDING_OWNER: { label: "Waiting for owner", tone: "violet" },
  OWNER_RELEASED: { label: "Released · admin switching", tone: "blue" },
  OWNER_DECLINED: { label: "Owner declined", tone: "zinc" },
  ESCALATED: { label: "Escalated to admin", tone: "amber" },
  REASSIGNED: { label: "Seat is yours", tone: "green" },
  RETURN_PENDING: { label: "Returning", tone: "blue" },
  RETURNED: { label: "Returned", tone: "zinc" },
  CANCELLED: { label: "Cancelled", tone: "zinc" },
};

export function RequestStatusBadge({ status, perspective }: { status: RequestStatus; perspective?: "owner" }) {
  const s = STATUS_LABEL[status];
  const label =
    perspective === "owner" && status === "REASSIGNED"
      ? "On loan"
      : perspective === "owner" && status === "PENDING_OWNER"
        ? "Needs your answer"
        : s.label;
  return (
    <Badge tone={s.tone} dot pulse={status === "PENDING_OWNER" || status === "ESCALATED"}>
      {label}
    </Badge>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: LucideIcon;
  tone: "violet" | "green" | "amber" | "rose";
}) {
  const iconTone = {
    violet: "bg-brand-50 text-brand-600 ring-brand-600/10",
    green: "bg-emerald-50 text-emerald-600 ring-emerald-600/10",
    amber: "bg-amber-50 text-amber-600 ring-amber-600/10",
    rose: "bg-rose-50 text-rose-600 ring-rose-600/10",
  }[tone];
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[13px] font-medium text-zinc-500">{label}</div>
          <div className="mt-2 text-[28px] font-semibold leading-none tracking-tight tabular-nums text-zinc-950">
            {value}
          </div>
        </div>
        <div className={cn("grid size-9 place-items-center rounded-xl ring-1 ring-inset", iconTone)}>
          <Icon className="size-[18px]" />
        </div>
      </div>
      {hint ? <div className="mt-3 text-xs text-zinc-500">{hint}</div> : null}
    </Card>
  );
}

const METER_BAR = { green: "bg-emerald-500", amber: "bg-amber-500", rose: "bg-rose-500" } as const;

export function LimitMeter({ label, w, now }: { label: string; w: LimitWindow | null; now: Date }) {
  if (!w) {
    return (
      <div>
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-medium text-zinc-500">{label}</span>
          <span className="text-zinc-300">–</span>
        </div>
        <div className="mt-1.5 h-1.5 rounded-full bg-zinc-100" />
      </div>
    );
  }
  const tone = limitTone(w.leftPct);
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-zinc-500">{label}</span>
        <span className="font-semibold tabular-nums text-zinc-900">
          {w.usedPct}%<span className="ml-0.5 font-normal text-zinc-500">used</span>
          <span className="ml-1 font-normal text-zinc-400">· {w.leftPct}% left</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100">
        <div className={cn("h-full rounded-full transition-all", METER_BAR[tone])} style={{ width: `${w.usedPct}%` }} />
      </div>
      <div className="mt-1 text-[11px] text-zinc-400">{w.refreshed ? "Reset, full again" : formatReset(w.resetsAt, now)}</div>
    </div>
  );
}

export function UsageMeters({ usage, now, className }: { usage: Usage; now: Date; className?: string }) {
  if (!usage.fiveHour && !usage.week) {
    return (
      <div className={cn("rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-400", className)}>
        No limit data yet. They arrive after the next reply in <span className="font-mono">claude</span>, or within a few minutes
        of using the VS Code panel.
      </div>
    );
  }
  return (
    <div className={className}>
      <div className="grid grid-cols-2 gap-4">
        <LimitMeter label="5-hour" w={usage.fiveHour} now={now} />
        <LimitMeter label="Weekly" w={usage.week} now={now} />
      </div>
      <div className="mt-1.5 text-[11px] text-zinc-400">Updated {timeAgo(usage.reportedAt, now)}</div>
    </div>
  );
}

/** Compact one-liner for tables: "5h 77% · wk 59%" */
export function UsageInline({ usage }: { usage: Usage }) {
  if (!usage.fiveHour && !usage.week) return <span className="text-zinc-300">–</span>;
  const part = (label: string, w: LimitWindow | null) =>
    w ? (
      <span className={cn("tabular-nums", { green: "text-emerald-700", amber: "text-amber-700", rose: "text-rose-700" }[limitTone(w.leftPct)])}>
        {label} {w.usedPct}%
      </span>
    ) : (
      <span className="text-zinc-300">{label} –</span>
    );
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-xs font-medium", usage.stale && "opacity-55")}
      title={usage.stale ? "Out of date: probably used more since the last report" : undefined}
    >
      {part("5h", usage.fiveHour)}
      <span className="text-zinc-300">·</span>
      {part("wk", usage.week)}
      <span className="font-normal text-zinc-400">used</span>
      {usage.stale ? <span className="font-normal text-amber-700">(old)</span> : null}
    </span>
  );
}

/** A one-line notice under a seat card / status card about which Claude account is in use. */
export function AccountNote({
  tone,
  children,
  className,
}: {
  tone: "amber" | "blue";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg px-3 py-2 text-xs ring-1 ring-inset",
        tone === "amber" ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-sky-50 text-sky-800 ring-sky-200",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description?: string }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-zinc-200 bg-white/50 px-6 py-12 text-center">
      <div className="grid size-11 place-items-center rounded-xl bg-white text-zinc-400 shadow-sm ring-1 ring-zinc-950/5">
        <Icon className="size-5" />
      </div>
      <div className="mt-4 text-sm font-medium text-zinc-900">{title}</div>
      {description ? <p className="mt-1 max-w-sm text-sm text-zinc-500">{description}</p> : null}
    </div>
  );
}
