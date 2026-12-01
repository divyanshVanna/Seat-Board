import { Activity, Armchair, CalendarRange, Cpu, Flame, Users } from "lucide-react";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { DayBars, Heatmap, Spark } from "@/components/charts";
import { Avatar, Badge, Card, PageHeader, SectionTitle, StatTile } from "@/components/ui";
import { dayLabel, DOW, formatTokens, hourLabel, local, teamAnalytics, weeklyDigest } from "@/lib/analytics";
import { config } from "@/lib/config";
import { displayName } from "@/lib/format";
import { requireUser } from "@/lib/session";

const shortDate = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: config.timezone, day: "numeric", month: "short" }).format(d);

export default async function AnalyticsPage() {
  const me = await requireUser();
  const now = new Date();
  const [t, week] = await Promise.all([teamAnalytics(now), weeklyDigest(now)]);

  const rows = [...t.rows].sort((a, b) => b.prompts7 - a.prompts7 || b.activeDays14 - a.activeDays14);
  const today = local(now).day;
  const activeToday = t.rows.filter((r) => r.spark.length && r.spark[r.spark.length - 1] > 0).length;
  const prompts7 = rows.reduce((a, r) => a + r.prompts7, 0);
  const tokens7 = rows.reduce((a, r) => a + r.tokens7, 0);
  const active7 = rows.filter((r) => r.prompts7 > 0).length;

  return (
    <div className="animate-fade-up">
      <AutoRefresh seconds={60} />
      <PageHeader
        title="Analytics"
        description="How the team uses Claude Code: when, how much, and whether the seats match the need. Click a name for their full page."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Prompts · 7 days" value={prompts7} hint={`Whole team · ${t.teamDaily.find((d) => d.day === today)?.prompts ?? 0} today`} icon={Activity} tone="violet" />
        <StatTile label="People active" value={`${active7}/${rows.length}`} hint={`In the last 7 days · ${activeToday} today`} icon={Users} tone="green" />
        <StatTile label="Tokens · 7 days" value={formatTokens(tokens7)} hint="Everything Claude processed for the team" icon={Cpu} tone="violet" />
        <StatTile label="Limit hits · 30 days" value={t.hits30} hint="Times someone's 5-hour or weekly limit ran out" icon={Flame} tone={t.hits30 ? "rose" : "green"} />
      </div>

      {/* ── Last week ──────────────────────────────────────── */}
      <SectionTitle title="Last week" description={`${shortDate(week.from)} – ${shortDate(new Date(week.to.getTime() - 1))}. Also posted to the admin Slack channel every Monday.`} />
      <Card className="grid gap-6 p-5 md:grid-cols-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">Totals</div>
          <div className="mt-2 space-y-1 text-sm text-zinc-700">
            <div>
              <b className="tabular-nums">{week.prompts}</b> prompts · <b className="tabular-nums">{formatTokens(week.tokens)}</b> tokens
            </div>
            <div>
              <b className="tabular-nums">{week.activePeople}</b> people active
            </div>
            <div>
              <b className="tabular-nums">{week.hits.length}</b> limit hits
            </div>
          </div>
        </div>
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">Most active</div>
          <ol className="mt-2 space-y-1 text-sm text-zinc-700">
            {week.top.length ? (
              week.top.map((p, i) => (
                <li key={p.name}>
                  {i + 1}. {p.name} · <span className="tabular-nums">{p.prompts}</span> prompts, {p.days} days
                </li>
              ))
            ) : (
              <li className="text-zinc-400">No activity recorded</li>
            )}
          </ol>
        </div>
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">Seats not used all week</div>
          <ul className="mt-2 space-y-1 text-sm text-zinc-700">
            {week.idleSeats.length ? (
              week.idleSeats.map((s) => (
                <li key={s.seat}>
                  {s.seat} · {s.holder}
                </li>
              ))
            ) : (
              <li className="text-zinc-400">Every seat was used</li>
            )}
          </ul>
        </div>
      </Card>

      {/* ── Team pattern ───────────────────────────────────── */}
      <SectionTitle title="When the team works" description="All prompts per hour of the week, last 4 weeks (IST)." />
      <Card className="p-5">
        <Heatmap grid={t.grid} days={DOW} hourLabel={hourLabel} />
      </Card>

      <SectionTitle title="Team prompts per day" description="Last 30 days." />
      <Card className="p-5">
        <DayBars data={t.teamDaily.map((d) => ({ label: dayLabel(d.day), value: d.prompts }))} unit="prompts" height={160} />
      </Card>

      {/* ── People ─────────────────────────────────────────── */}
      <SectionTitle title="People" count={rows.length} description="Sorted by prompts in the last 7 days." />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
          <thead>
            <tr className="border-b border-zinc-100 text-left text-xs font-medium uppercase tracking-wider text-zinc-400">
              <th className="px-5 py-3">Person</th>
              <th className="px-5 py-3">Seat</th>
              <th className="px-5 py-3 text-right">Prompts 7d</th>
              <th className="px-5 py-3">Last 14 days</th>
              <th className="px-5 py-3 text-right">Active days 14d</th>
              <th className="px-5 py-3 text-right">Active hours 7d</th>
              <th className="px-5 py-3 text-right">Tokens 7d</th>
              <th className="px-5 py-3 text-right">Weekly used</th>
              <th className="px-5 py-3 text-right">Limit hits 30d</th>
              <th className="px-5 py-3 text-right">VS Code</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map((r) => (
              <tr key={r.user.id} className="hover:bg-zinc-50/60">
                <td className="px-5 py-2.5">
                  <Link href={`/people/${r.user.id}`} className="flex items-center gap-2.5 hover:underline">
                    <Avatar user={r.user} size="sm" />
                    <span className="font-medium text-zinc-900">
                      {displayName(r.user)}
                      {r.user.id === me.id ? <span className="ml-1 text-xs font-normal text-brand-600">(you)</span> : null}
                    </span>
                  </Link>
                </td>
                <td className="px-5 py-2.5 text-zinc-600">{r.user.heldSeat?.label ?? <span className="text-zinc-400">None</span>}</td>
                <td className="px-5 py-2.5 text-right font-medium tabular-nums text-zinc-900">{r.prompts7}</td>
                <td className="px-5 py-2.5">
                  <Spark values={r.spark} label={`${displayName(r.user)} prompts per day`} />
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums text-zinc-600">{r.activeDays14}/14</td>
                <td className="px-5 py-2.5 text-right tabular-nums text-zinc-600">{r.activeHours7}</td>
                <td className="px-5 py-2.5 text-right tabular-nums text-zinc-600">{formatTokens(r.tokens7)}</td>
                <td className="px-5 py-2.5 text-right tabular-nums text-zinc-600">{r.weekUsed === null ? "–" : `${Math.round(r.weekUsed)}%`}</td>
                <td className="px-5 py-2.5 text-right tabular-nums">{r.hits30 ? <span className="text-rose-700">{r.hits30}</span> : <span className="text-zinc-400">0</span>}</td>
                <td className="px-5 py-2.5 text-right tabular-nums text-zinc-600">{r.vscodeShare === null ? "–" : `${r.vscodeShare}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* ── Seats ──────────────────────────────────────────── */}
      <SectionTitle title="Are the seats in the right hands?" description="Last 14 days per seat." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {t.seatRows.map(({ seat, activeDays14, prompts7, hits30 }) => {
          const signal = !seat.holder
            ? { label: "Unassigned", tone: "violet" as const }
            : hits30 >= 2
              ? { label: "Hitting limits · needs more", tone: "rose" as const }
              : activeDays14 >= 6
                ? { label: "Well used", tone: "green" as const }
                : activeDays14 <= 2
                  ? { label: "Underused · could move", tone: "amber" as const }
                  : { label: "Light use", tone: "zinc" as const };
          return (
            <Card key={seat.id} className="p-5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <Armchair className="size-3.5" /> {seat.label}
                </span>
                <Badge tone={signal.tone}>{signal.label}</Badge>
              </div>
              <div className="mt-3 text-sm font-medium text-zinc-900">
                {seat.holder ? (
                  <Link href={`/people/${seat.holder.id}`} className="hover:underline">
                    {displayName(seat.holder)}
                  </Link>
                ) : (
                  <span className="text-zinc-400">Nobody</span>
                )}
              </div>
              <div className="mt-2 flex gap-4 text-[13px] text-zinc-500">
                <span className="flex items-center gap-1">
                  <CalendarRange className="size-3.5" /> {activeDays14}/14 days
                </span>
                <span>{prompts7} prompts 7d</span>
                <span>{hits30} limit hits</span>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
