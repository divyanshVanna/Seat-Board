import { Activity, ArrowLeft, CalendarClock, Clock, Cpu, Flame, Gauge, KeyRound, MonitorSmartphone, Repeat, Timer, Zap } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { DayBars, Heatmap, ShareBar } from "@/components/charts";
import { LimitChart } from "@/components/limit-chart";
import { AccountNote, Avatar, Badge, Card, PresenceBadge, RequestStatusBadge, SectionTitle, StatTile, UsageMeters } from "@/components/ui";
import { dayLabel, DOW, formatTokens, hourLabel, personAnalytics } from "@/lib/analytics";
import { onOtherAccount } from "@/lib/claude-account";
import { config } from "@/lib/config";
import { displayName, firstName, timeAgo } from "@/lib/format";
import { presenceOf } from "@/lib/presence";
import { utilization } from "@/lib/report";
import { requireUser } from "@/lib/session";
import { usageOf } from "@/lib/usage";

const REC = {
  core: { label: "Core user · keep the seat", tone: "green" },
  underused: { label: "Underused · could lend the seat", tone: "amber" },
  "needs-seat": { label: "Needs a seat", tone: "violet" },
} as const;

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: config.timezone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d);

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  const now = new Date();
  const [a, report] = await Promise.all([personAnalytics(id, now), utilization(14)]);
  if (!a) notFound();

  const { user, totals, pattern, limits } = a;
  const isMe = user.id === me.id;
  const presence = presenceOf(user, now);
  const usage = usageOf(user, now);
  const rec = report.rows.get(user.id)?.recommendation ?? null;
  const hitsIn = (w: string) => limits.hits.filter((h) => h.window === w).length;
  const sevenDays = { from: now.getTime() - 7 * 86_400_000, to: now.getTime() };

  return (
    <div className="animate-fade-up">
      <AutoRefresh seconds={60} />
      <Link href="/analytics" className="mb-5 inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900">
        <ArrowLeft className="size-4" /> Team analytics
      </Link>

      {/* ── Header ─────────────────────────────────────────── */}
      <Card className="p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Avatar user={user} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-semibold tracking-tight text-zinc-950">
                  {displayName(user)}
                  {isMe ? <span className="ml-1.5 text-sm font-normal text-brand-600">(you)</span> : null}
                </h1>
                <PresenceBadge presence={presence} />
                {rec ? <Badge tone={REC[rec].tone}>{REC[rec].label}</Badge> : null}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-zinc-500">
                <span>{user.email}</span>
                <span>{user.heldSeat ? user.heldSeat.label : "No seat"}</span>
                <span>Claude account: {user.claudeEmail ?? user.email}</span>
                <span>Last active {timeAgo(user.lastPingAt, now)}</span>
              </div>
            </div>
          </div>
          <UsageMeters usage={usage} now={now} className="w-full max-w-sm" />
        </div>
        {onOtherAccount(user) ? (
          <AccountNote tone="amber" className="mt-4">
            Claude Code on {firstName(user)}&apos;s laptop is signed in as <b>{user.claudeAccountEmail}</b>, not their own account.
          </AccountNote>
        ) : null}
      </Card>

      {/* ── Headline numbers ───────────────────────────────── */}
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Prompts · 7 days" value={totals.prompts7} hint={`${totals.prompts30} in 30 days · ${totals.avgPromptsPerActiveDay}/active day`} icon={Activity} tone="violet" />
        <StatTile label="Active days" value={`${totals.activeDays7}/7`} hint={`${totals.activeDays30}/30 days · ${totals.activeHours7} active hours this week`} icon={CalendarClock} tone="green" />
        <StatTile label="Tokens · 7 days" value={formatTokens(totals.tokens7)} hint={`${formatTokens(totals.output7)} written by Claude · ${formatTokens(totals.tokens30)} in 30 days`} icon={Cpu} tone="violet" />
        <StatTile
          label="Limit hits · 30 days"
          value={limits.hits.length}
          hint={limits.hits.length ? `${hitsIn("five_hour")}× 5-hour, ${hitsIn("seven_day")}× weekly · ${limits.blockedHours}h blocked` : "Never ran out"}
          icon={Flame}
          tone={limits.hits.length ? "rose" : "green"}
        />
      </div>

      {/* ── Limits over time ───────────────────────────────── */}
      <SectionTitle title="Limit used over the last 7 days" description="Each reading from the status line or the background refresh. Same % as claude.ai → Settings → Usage." />
      <Card className="p-5">
        <LimitChart
          points={limits.series.map((p) => ({ t: p.at.getTime(), five: p.five, week: p.week }))}
          timezone={config.timezone}
          {...sevenDays}
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Projection label="5-hour window" p={limits.projection.fiveHour} resetsAt={user.fiveHourResetsAt} />
          <Projection label="Weekly" p={limits.projection.week} resetsAt={user.weekResetsAt} />
        </div>
      </Card>

      {/* ── Pattern ────────────────────────────────────────── */}
      <SectionTitle title="When they work" description="Prompts per hour of the week, last 4 weeks (IST)." />
      <Card className="p-5">
        <Heatmap grid={pattern.grid} days={DOW} hourLabel={hourLabel} />
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-zinc-100 pt-4 text-sm lg:grid-cols-4">
          <Fact icon={Clock} label="Usually starts" value={pattern.typicalStart !== null ? hourLabel(pattern.typicalStart) : "–"} />
          <Fact icon={Clock} label="Usually stops" value={pattern.typicalEnd !== null ? hourLabel((pattern.typicalEnd + 1) % 24) : "–"} />
          <Fact
            icon={Zap}
            label="Busiest slot"
            value={pattern.busiest ? `${DOW[pattern.busiest.dow]} ${hourLabel(pattern.busiest.hour)}` : "–"}
          />
          <Fact icon={Timer} label="Avg session" value={pattern.avgSessionMin !== null ? `${pattern.avgSessionMin} min` : "–"} />
        </div>
      </Card>

      {/* ── Daily ──────────────────────────────────────────── */}
      <SectionTitle title="Day by day" description="Last 30 days." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-4 text-sm font-medium text-zinc-900">Prompts</div>
          <DayBars data={a.daily.map((d) => ({ label: dayLabel(d.day), value: d.prompts }))} unit="prompts" />
        </Card>
        <Card className="p-5">
          <div className="mb-4 text-sm font-medium text-zinc-900">Tokens</div>
          <DayBars data={a.daily.map((d) => ({ label: dayLabel(d.day), value: d.tokens }))} unit="tokens" format={formatTokens} />
        </Card>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-[13px] text-zinc-500 hover:text-zinc-800">Show as a table</summary>
        <Card className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-zinc-100 text-left text-xs uppercase tracking-wider text-zinc-400">
                <th className="px-4 py-2">Day</th>
                <th className="px-4 py-2 text-right">Prompts</th>
                <th className="px-4 py-2 text-right">Sessions</th>
                <th className="px-4 py-2 text-right">Active hours</th>
                <th className="px-4 py-2 text-right">Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {[...a.daily].reverse().map((d) => (
                <tr key={d.day}>
                  <td className="px-4 py-1.5 text-zinc-600">{dayLabel(d.day)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{d.prompts}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{d.sessions}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{d.activeHours}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{formatTokens(d.tokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </details>

      {/* ── Where & what ───────────────────────────────────── */}
      <div className="mt-12 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-medium text-zinc-900">
            <MonitorSmartphone className="size-4 text-zinc-400" /> Where they work (prompts, 30 days)
          </div>
          <ShareBar
            parts={[
              { label: "Terminal", value: a.where.cli },
              { label: "VS Code", value: a.where.vscode },
              { label: "Other / older setup", value: a.where.other },
            ]}
          />
        </Card>
        <Card className="p-5">
          <div className="mb-4 flex items-center gap-2 text-sm font-medium text-zinc-900">
            <Cpu className="size-4 text-zinc-400" /> Models (tokens written, 30 days)
          </div>
          <ShareBar parts={a.models.slice(0, 3).map((m) => ({ label: m.family, value: m.out }))} format={formatTokens} />
        </Card>
      </div>

      {/* ── Limit hits ─────────────────────────────────────── */}
      <SectionTitle title="Limit hits" count={limits.hits.length} description="Times a window ran out in the last 30 days." />
      {limits.hits.length === 0 ? (
        <Card className="p-5 text-sm text-zinc-500">No limit hits. 🎉</Card>
      ) : (
        <Card className="divide-y divide-zinc-100">
          {limits.hits.map((h) => (
            <div key={h.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <Badge tone="rose" dot>
                {h.window === "five_hour" ? "5-hour limit" : "Weekly limit"}
              </Badge>
              <span className="text-zinc-700">Ran out {when(h.hitAt)}</span>
              <span className="text-zinc-400">· reset {when(h.resetsAt)}</span>
            </div>
          ))}
        </Card>
      )}

      {/* ── Sessions ───────────────────────────────────────── */}
      <SectionTitle title="Recent sessions" description="Latest Claude Code sessions on this account." />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm [&_td]:whitespace-nowrap">
          <thead>
            <tr className="border-b border-zinc-100 text-left text-xs uppercase tracking-wider text-zinc-400">
              <th className="px-5 py-3">Started</th>
              <th className="px-5 py-3">Length</th>
              <th className="px-5 py-3">Where</th>
              <th className="px-5 py-3 text-right">Prompts</th>
              <th className="px-5 py-3 text-right">Tokens</th>
              <th className="px-5 py-3">Laptop</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {a.sessions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-6 text-center text-zinc-400">
                  No sessions recorded yet. They appear after the latest Setup.
                </td>
              </tr>
            ) : (
              a.sessions.map((s) => (
                <tr key={s.id}>
                  <td className="px-5 py-2.5 text-zinc-700">{when(s.startedAt)}</td>
                  <td className="px-5 py-2.5 tabular-nums text-zinc-600">{Math.max(1, Math.round((s.lastAt.getTime() - s.startedAt.getTime()) / 60_000))} min</td>
                  <td className="px-5 py-2.5 text-zinc-600">{s.source === "cli" ? "Terminal" : s.source === "vscode" ? "VS Code" : "Other"}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{s.prompts}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{formatTokens(s.inputTokens + s.outputTokens + s.cacheReadTokens + s.cacheWriteTokens)}</td>
                  <td className="px-5 py-2.5 text-zinc-600">
                    {s.reporter && s.reporterId !== user.id ? <Badge tone="amber">{firstName(s.reporter)}&apos;s laptop</Badge> : "Own"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {/* ── Accounts & seat history ────────────────────────── */}
      <div className="mt-12 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium text-zinc-900">
            <KeyRound className="size-4 text-zinc-400" /> Account check (30 days)
          </div>
          {a.accounts.othersOnMine.length === 0 && a.accounts.mineOnOthers.length === 0 ? (
            <p className="text-sm text-zinc-500">Only used on {isMe ? "your" : "their"} own laptop, with {isMe ? "your" : "their"} own account.</p>
          ) : (
            <ul className="space-y-2 text-sm text-zinc-700">
              {a.accounts.othersOnMine.map((s) => (
                <li key={s.id}>
                  {firstName(s.reporter!)}&apos;s laptop used this account · {when(s.startedAt)} · {s.prompts} prompts
                </li>
              ))}
              {a.accounts.mineOnOthers.map((s) => (
                <li key={s.id}>
                  This laptop used {firstName(s.user)}&apos;s account · {when(s.startedAt)} · {s.prompts} prompts
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium text-zinc-900">
            <Repeat className="size-4 text-zinc-400" /> Seat history (90 days)
          </div>
          {a.requests.length === 0 ? (
            <p className="text-sm text-zinc-500">No seat requests.</p>
          ) : (
            <ul className="space-y-2.5">
              {a.requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm text-zinc-700">
                  <span className="text-zinc-400">{when(r.createdAt)}</span>
                  {r.requesterId === user.id ? (
                    <>Asked for {r.seat.label}{r.owner ? ` (${firstName(r.owner)})` : ""}</>
                  ) : (
                    <>{firstName(r.requester)} asked for this seat</>
                  )}
                  <RequestStatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-xs text-zinc-500">
        <Icon className="size-3.5" /> {label}
      </div>
      <div className="mt-1 font-medium text-zinc-900">{value}</div>
    </div>
  );
}

function Projection({
  label,
  p,
  resetsAt,
}: {
  label: string;
  p: { runsOutAt: Date | null; beforeReset: boolean; ratePerHour: number | null } | null;
  resetsAt: Date | null;
}) {
  let text = "Not enough data yet";
  let tone = "text-zinc-500";
  if (p) {
    if (p.beforeReset && p.runsOutAt) {
      text = `At this pace it runs out ${when(p.runsOutAt)}, before the reset${resetsAt ? ` (${when(resetsAt)})` : ""}.`;
      tone = "text-rose-700";
    } else {
      text = `At this pace it lasts until the reset${resetsAt ? ` (${when(resetsAt)})` : ""}.`;
      tone = "text-emerald-700";
    }
  }
  return (
    <div className="flex items-start gap-2 rounded-xl bg-zinc-50 px-3.5 py-2.5 text-[13px]">
      <Gauge className="mt-0.5 size-4 shrink-0 text-zinc-400" />
      <div>
        <div className="font-medium text-zinc-900">{label}</div>
        <div className={tone}>{text}</div>
      </div>
    </div>
  );
}
