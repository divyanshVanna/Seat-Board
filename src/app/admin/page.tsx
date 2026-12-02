import {
  ArrowRight,
  Armchair,
  BarChart3,
  Check,
  ClipboardList,
  ExternalLink,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UserPlus,
  X,
} from "lucide-react";
import {
  adminAddMember,
  adminAssignSeat,
  adminCloseRequest,
  adminCreateSeat,
  adminDeleteSeat,
  adminDismissClaudeAccount,
  adminLinkClaudeAccount,
  adminReassignDone,
  adminReturnDone,
  adminSetRole,
} from "@/app/actions";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  PresenceBadge,
  RequestStatusBadge,
  SectionTitle,
  StatTile,
  UsageInline,
} from "@/components/ui";
import { expectedClaudeEmail, LATEST_SCRIPTS, onOtherAccount, onOtherOrg, scriptsOutdated, teamOrg } from "@/lib/claude-account";
import { usageOf } from "@/lib/usage";
import { buttonClass } from "@/lib/cn";
import { config } from "@/lib/config";
import { prisma } from "@/lib/db";
import { displayName, firstName, timeAgo } from "@/lib/format";
import { presenceOf } from "@/lib/presence";
import { utilization, type Recommendation } from "@/lib/report";
import { ADMIN_TASK_STATUSES, escalateStale } from "@/lib/requests";
import { requireAdmin } from "@/lib/session";
import { slackEnabled } from "@/lib/slack";

const input =
  "h-10 w-full rounded-xl border-0 bg-white px-3.5 text-sm text-zinc-900 shadow-sm ring-1 ring-inset ring-zinc-200 placeholder:text-zinc-400 focus:ring-2 focus:ring-brand-500 focus:outline-none";

const REC: Record<Exclude<Recommendation, null>, { label: string; tone: "green" | "amber" | "violet" }> = {
  core: { label: "Core user · keep seat", tone: "green" },
  underused: { label: "Underused · can lend", tone: "amber" },
  "needs-seat": { label: "Needs a seat", tone: "violet" },
};

export default async function AdminPage() {
  const me = await requireAdmin();
  await escalateStale();

  const [tasks, seatsRaw, users, report, unknownAccounts] = await Promise.all([
    prisma.seatRequest.findMany({
      where: { status: { in: ADMIN_TASK_STATUSES } },
      include: { requester: true, owner: true, seat: true },
      orderBy: { updatedAt: "asc" },
    }),
    prisma.seat.findMany({ include: { holder: true, homeOwner: true } }),
    prisma.user.findMany({ include: { heldSeat: true, homeSeat: true } }),
    utilization(14),
    prisma.unknownClaudeAccount.findMany({ include: { reporter: true }, orderBy: { seenAt: "desc" } }),
  ]);

  const seats = seatsRaw.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const people = users.sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const now = new Date();
  const onOther = people.filter((u) => onOtherAccount(u));
  const team = teamOrg(people);
  const otherOrg = people.filter((u) => onOtherOrg(u, team));
  const outdated = people.filter((u) => scriptsOutdated(u));
  const ownerOf = (email: string) => people.find((u) => expectedClaudeEmail(u) === email) ?? null;
  const underused = [...report.rows.values()].filter((r) => r.recommendation === "underused").length;

  return (
    <div className="animate-fade-up">
      <AutoRefresh seconds={30} />
      <PageHeader
        title="Admin"
        description={
          <>
            Seat changes happen in Claude&apos;s admin settings. Do the change there, then mark it done here so the board stays in sync.
          </>
        }
        action={
          <a href={config.claudeAdminUrl} target="_blank" rel="noreferrer" className={buttonClass("secondary", "md")}>
            Open Claude admin <ExternalLink className="size-4" />
          </a>
        }
      />

      {!slackEnabled() ? (
        <div className="mb-6 flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
          <TriangleAlert className="size-4 shrink-0" />
          Slack isn&apos;t connected, so owners and admins only see requests in the dashboard. Set SLACK_BOT_TOKEN to enable DMs.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Open tasks" value={tasks.length} hint="Waiting for a seat switch" icon={ClipboardList} tone="violet" />
        <StatTile label="Seats you have" value={seats.length} icon={Armchair} tone="green" />
        <StatTile
          label="Seats the data suggests"
          value={report.seatsNeeded}
          hint={`Core users + people who keep asking (${report.days}d)`}
          icon={BarChart3}
          tone={report.seatsNeeded > seats.length ? "rose" : "green"}
        />
        <StatTile label="Underused seats" value={underused} hint={`Active on ≤ ${Math.floor(report.days * 0.15)} of the last ${report.days} days`} icon={TriangleAlert} tone="amber" />
      </div>

      {/* ── Tasks ──────────────────────────────────────────── */}
      <SectionTitle title="Tasks" count={tasks.length} description="Oldest first. Each one is a single change in Claude admin." />
      {tasks.length === 0 ? (
        <EmptyState icon={Check} title="All caught up" description="New seat switches will appear here and in your Slack admin channel." />
      ) : (
        <div className="space-y-3">
          {tasks.map((t) => {
            const isReturn = t.status === "RETURN_PENDING";
            const from = isReturn ? t.requester : t.owner;
            const to = isReturn ? t.owner : t.requester;
            const ownerPresence = t.owner ? presenceOf(t.owner, now) : null;
            return (
              <Card key={t.id} className="p-5">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">{t.seat.label}</span>
                      <RequestStatusBadge status={t.status} />
                      <span className="text-xs text-zinc-400">· updated {timeAgo(t.updatedAt, now)}</span>
                    </div>
                    <div className="mt-3 flex items-center gap-3">
                      <Person user={from} fallback="Unassigned" />
                      <ArrowRight className="size-4 shrink-0 text-zinc-300" />
                      <Person user={to} fallback="Leave unassigned" />
                    </div>
                    {t.status === "ESCALATED" && t.owner && ownerPresence ? (
                      <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-zinc-600">
                        {firstName(t.owner)} didn&apos;t answer in {config.escalateAfterMinutes} min. Their status:
                        <PresenceBadge presence={ownerPresence} />
                        <span className="text-zinc-400">last active {timeAgo(t.owner.lastPingAt, now)}</span>
                      </p>
                    ) : null}
                    {t.note && !isReturn ? <p className="mt-2 text-[13px] text-zinc-500">&ldquo;{t.note}&rdquo;</p> : null}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {!isReturn ? (
                      <ActionForm action={adminCloseRequest}>
                        <input type="hidden" name="requestId" value={t.id} />
                        <SubmitButton variant="ghost" icon={<X className="size-4" />}>
                          Close
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                    <ActionForm action={isReturn ? adminReturnDone : adminReassignDone}>
                      <input type="hidden" name="requestId" value={t.id} />
                      <SubmitButton variant="success" icon={<Check className="size-4" />}>
                        Done in Claude admin
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Seat roster ────────────────────────────────────── */}
      <SectionTitle title="Seat roster" count={seats.length} description="Who permanently owns each seat. Keep it matching Claude admin." />
      <Card className="overflow-hidden">
        <div className="divide-y divide-zinc-100">
          {seats.map((s) => (
            <div key={s.id} className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center">
              <div className="w-24 shrink-0 text-sm font-semibold text-zinc-900">{s.label}</div>
              <div className="min-w-0 flex-1 text-sm">
                {s.holder ? (
                  <div className="flex items-center gap-2">
                    <Avatar user={s.holder} size="sm" />
                    <span className="truncate text-zinc-800">{displayName(s.holder)}</span>
                    <PresenceBadge presence={presenceOf(s.holder, now)} />
                    <UsageInline usage={usageOf(s.holder, now)} />
                    {s.homeOwner && s.homeOwnerId !== s.holderId ? (
                      <Badge tone="blue">on loan from {firstName(s.homeOwner)}</Badge>
                    ) : null}
                  </div>
                ) : (
                  <span className="text-zinc-400">Unassigned</span>
                )}
              </div>
              <ActionForm action={adminAssignSeat} className="flex gap-2">
                <input type="hidden" name="seatId" value={s.id} />
                <select name="userId" defaultValue={s.homeOwnerId ?? s.holderId ?? ""} className={input + " w-52"}>
                  <option value="">Unassigned</option>
                  {people.map((u) => (
                    <option key={u.id} value={u.id}>
                      {displayName(u)}
                    </option>
                  ))}
                </select>
                <SubmitButton variant="secondary">Save</SubmitButton>
              </ActionForm>
              <ActionForm action={adminDeleteSeat}>
                <input type="hidden" name="seatId" value={s.id} />
                <SubmitButton variant="ghost" size="md" icon={<Trash2 className="size-4" />}>
                  <span className="sr-only">Remove</span>
                </SubmitButton>
              </ActionForm>
            </div>
          ))}
        </div>
        <ActionForm action={adminCreateSeat} className="flex gap-2 border-t border-zinc-100 bg-zinc-50/60 px-5 py-4">
          <input name="label" placeholder={`Seat ${seats.length + 1}`} className={input + " max-w-xs"} />
          <SubmitButton variant="primary" icon={<Plus className="size-4" />}>
            Add seat
          </SubmitButton>
        </ActionForm>
      </Card>

      {/* ── Claude accounts ────────────────────────────────── */}
      <SectionTitle
        title="Claude accounts"
        count={onOther.length + unknownAccounts.length}
        description="Which Claude account each laptop is signed in to. Activity and limits always go to the account owner's card."
      />
      {onOther.length + unknownAccounts.length === 0 ? (
        <EmptyState icon={KeyRound} title="Every laptop is on its own account" description="If someone signs in to Claude Code with another account, it shows up here." />
      ) : (
        <Card className="divide-y divide-zinc-100">
          {onOther.map((u) => {
            const owner = ownerOf(u.claudeAccountEmail!);
            return (
              <div key={u.id} className="flex flex-col gap-2 px-5 py-4 md:flex-row md:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-2.5 text-sm">
                  <Avatar user={u} size="sm" />
                  <span className="truncate text-zinc-800">
                    <b className="font-medium text-zinc-900">{displayName(u)}</b>'s laptop is signed in as{" "}
                    <span className="font-mono text-[13px]">{u.claudeAccountEmail}</span>
                    {owner ? <> ({firstName(owner)}'s account)</> : null}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  {owner ? <Badge tone="amber">Not their account</Badge> : <Badge tone="rose">Not on Seat Board</Badge>}
                  seen {timeAgo(u.claudeAccountSeenAt, now)}
                </div>
              </div>
            );
          })}
          {unknownAccounts.map((a) => (
            <div key={a.email} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1 text-sm">
                <div className="truncate font-mono text-[13px] text-zinc-900">{a.email}</div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  Unknown account{a.reporter ? <> · reported from {firstName(a.reporter)}'s laptop</> : null} · {timeAgo(a.seenAt, now)}. Its limits
                  aren't shown until you link it.
                </div>
              </div>
              <ActionForm action={adminLinkClaudeAccount} className="flex gap-2">
                <input type="hidden" name="email" value={a.email} />
                <select name="userId" defaultValue="" required className={input + " w-52"}>
                  <option value="" disabled>
                    Belongs to…
                  </option>
                  {people.map((u) => (
                    <option key={u.id} value={u.id}>
                      {displayName(u)}
                    </option>
                  ))}
                </select>
                <SubmitButton variant="secondary">Link</SubmitButton>
              </ActionForm>
              <ActionForm action={adminDismissClaudeAccount}>
                <input type="hidden" name="email" value={a.email} />
                <SubmitButton variant="ghost" size="md" icon={<X className="size-4" />}>
                  <span className="sr-only">Dismiss</span>
                </SubmitButton>
              </ActionForm>
            </div>
          ))}
        </Card>
      )}

      {/* ── Laptop setup ───────────────────────────────────── */}
      <SectionTitle
        title="Laptop setup"
        count={otherOrg.length + outdated.length}
        description={`Team org: ${team?.name ?? "not known yet"} · latest scripts ${LATEST_SCRIPTS}. People update from the Setup page (one copy-paste, no new key).`}
      />
      {otherOrg.length + outdated.length === 0 ? (
        <EmptyState icon={Check} title="Every connected laptop is up to date" description="Org mismatches and old scripts show up here." />
      ) : (
        <Card className="divide-y divide-zinc-100">
          {otherOrg.map((u) => (
            <div key={`org-${u.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <Avatar user={u} size="sm" />
              <span className="font-medium text-zinc-900">{displayName(u)}</span>
              <span className="text-zinc-600">reports limits from org &ldquo;{u.claudeOrgName ?? u.claudeOrgId}&rdquo;, so they&apos;re not shown</span>
              <Badge tone="amber">Other Claude org</Badge>
            </div>
          ))}
          {outdated.map((u) => (
            <div key={`v-${u.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <Avatar user={u} size="sm" />
              <span className="font-medium text-zinc-900">{displayName(u)}</span>
              <span className="text-zinc-600">scripts {u.scriptVersion ?? "older than 2026.12.2"}</span>
              <Badge tone="blue">Needs update</Badge>
            </div>
          ))}
        </Card>
      )}

      {/* ── Utilization ────────────────────────────────────── */}
      <SectionTitle
        title={`Usage over the last ${report.days} days`}
        description="Use this to decide who keeps a permanent seat and whether to buy more."
      />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[880px] text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
          <thead>
            <tr className="border-b border-zinc-100 text-left text-xs font-medium uppercase tracking-wider text-zinc-400">
              <th className="px-5 py-3">Person</th>
              <th className="px-5 py-3">Seat</th>
              <th className="px-5 py-3">Limits left</th>
              <th className="px-5 py-3">Active days</th>
              <th className="px-5 py-3">Sessions</th>
              <th className="px-5 py-3">Requests (30d)</th>
              <th className="px-5 py-3">Signal</th>
              <th className="px-5 py-3 text-right">Role</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {people.map((u) => {
              const r = report.rows.get(u.id)!;
              const pct = Math.round((r.activeDays / report.days) * 100);
              return (
                <tr key={u.id} className="hover:bg-zinc-50/60">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar user={u} size="sm" />
                      <div className="min-w-0">
                        <Link href={`/people/${u.id}`} className="block truncate font-medium text-zinc-900 hover:underline">
                          {displayName(u)}
                        </Link>
                        <div className="truncate text-xs text-zinc-500">
                          {u.hookKeyHash ? `last ping ${timeAgo(u.lastPingAt, now)}` : "hook not connected"}
                          {u.claudeEmail ? <> · Claude: <span className="font-mono">{u.claudeEmail}</span></> : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-zinc-600">{u.heldSeat?.label ?? <span className="text-zinc-400">None</span>}</td>
                  <td className="px-5 py-3">
                    <UsageInline usage={usageOf(u, now)} />
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-100">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="tabular-nums text-zinc-600">
                        {r.activeDays}/{report.days}
                      </span>
                    </div>
                  </td>
                  <td className="px-5 py-3 tabular-nums text-zinc-600">{r.sessions}</td>
                  <td className="px-5 py-3 tabular-nums text-zinc-600">{r.requests30d}</td>
                  <td className="px-5 py-3">
                    {r.recommendation ? <Badge tone={REC[r.recommendation].tone}>{REC[r.recommendation].label}</Badge> : <span className="text-zinc-300">–</span>}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <ActionForm action={adminSetRole} className="inline-flex">
                      <input type="hidden" name="userId" value={u.id} />
                      <input type="hidden" name="role" value={u.role === "ADMIN" ? "MEMBER" : "ADMIN"} />
                      {u.role === "ADMIN" ? (
                        <SubmitButton variant="ghost" size="sm" icon={<ShieldCheck className="size-3.5 text-brand-600" />}>
                          {u.id === me.id ? "Admin (you)" : "Admin"}
                        </SubmitButton>
                      ) : (
                        <SubmitButton variant="ghost" size="sm">
                          Make admin
                        </SubmitButton>
                      )}
                    </ActionForm>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      {/* ── Add member ─────────────────────────────────────── */}
      <SectionTitle title="Add a teammate" description="Pre-add people so you can assign seats before they sign in." />
      <Card className="p-5">
        <ActionForm action={adminAddMember} className="flex flex-col gap-2 sm:flex-row">
          <input name="name" placeholder="Full name" className={input} />
          <input name="email" type="email" required placeholder="name@company.com" className={input} />
          <SubmitButton icon={<UserPlus className="size-4" />}>Add</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}

function Person({ user, fallback }: { user: { name: string | null; email: string; image?: string | null } | null; fallback: string }) {
  if (!user) return <span className="text-sm text-zinc-400">{fallback}</span>;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Avatar user={user} size="sm" />
      <span className="truncate text-sm font-medium text-zinc-900">{displayName(user)}</span>
    </div>
  );
}
