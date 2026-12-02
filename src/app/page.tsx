import { Activity, Armchair, ArrowRightLeft, Clock, Gauge, Moon, Plug, Sparkles, Users, Zap } from "lucide-react";
import Link from "next/link";
import { toggleLimitReached } from "./actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { RequestDialog } from "@/components/request-dialog";
import {
  AccountNote,
  Avatar,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  PresenceBadge,
  RequestStatusBadge,
  SectionTitle,
  StatTile,
  UsageMeters,
} from "@/components/ui";
import { findAccountOwner, onOtherAccount, onOtherOrg, scriptsOutdated, teamOrg } from "@/lib/claude-account";
import { limitExhausted, usageOf } from "@/lib/usage";
import { buttonClass, cn } from "@/lib/cn";
import { prisma } from "@/lib/db";
import { displayName, firstName, timeAgo } from "@/lib/format";
import { idleScore, limitReported, presenceOf, type Presence } from "@/lib/presence";
import { escalateStale, OPEN_STATUSES } from "@/lib/requests";
import { requireUser } from "@/lib/session";

const latest = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));

export default async function BoardPage() {
  const me = await requireUser();
  await escalateStale();

  const [seatsRaw, openRequests, seatless, orgs] = await Promise.all([
    prisma.seat.findMany({ include: { holder: { include: { lastReporter: true } }, homeOwner: true } }),
    prisma.seatRequest.findMany({
      where: { status: { in: OPEN_STATUSES } },
      include: { requester: true },
    }),
    prisma.user.findMany({ where: { heldSeat: { is: null } }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ select: { claudeOrgId: true, claudeOrgName: true } }),
  ]);

  const now = new Date();
  const seats = seatsRaw
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    .map((seat) => {
      const presence: Presence = seat.holder
        ? presenceOf(seat.holder, now)
        : { state: "never", lastPingAt: null, idleDays: Infinity };
      const usage = seat.holder ? usageOf(seat.holder, now) : null;
      return { ...seat, presence, usage, score: seat.holder ? idleScore(presence) : 100_000 };
    });

  // Team capacity: average weekly limit left across seat holders that report usage
  const weekly = seats.map((s) => s.usage?.week?.usedPct).filter((v): v is number => v !== undefined);
  const staleSeats = seats.filter((s) => s.usage?.stale && s.usage.week).length;
  const avgWeekUsed = weekly.length ? Math.round(weekly.reduce((a, b) => a + b, 0) / weekly.length) : null;

  const requestBySeat = new Map(openRequests.map((r) => [r.seatId, r]));
  const myOpen = openRequests.find((r) => r.requesterId === me.id);
  const waitingIds = new Set(
    openRequests.filter((r) => r.status !== "REASSIGNED" && r.status !== "RETURN_PENDING").map((r) => r.requesterId),
  );

  const canBorrow = !me.heldSeat && !myOpen;
  const bestPick = canBorrow
    ? seats.filter((s) => !requestBySeat.has(s.id) && s.score >= 100).sort((a, b) => b.score - a.score)[0]
    : undefined;

  const active = seats.filter((s) => s.presence.state === "active").length;
  const idle = seats.filter((s) => s.holder && (s.presence.state === "idle" || s.presence.state === "never")).length;
  const mePresence = presenceOf(me, now);
  const myLimit = limitReported(me, now);
  const myUsage = usageOf(me, now);
  // Claude Code on my laptop is signed in to another account: say whose card its numbers go to
  const myOtherAccount = onOtherAccount(me) ? me.claudeAccountEmail! : null;
  const myOtherOwner = myOtherAccount ? await findAccountOwner(myOtherAccount) : null;
  const team = teamOrg(orgs);
  const orgName = (n: string | null) => (n ? `"${n}"` : "another organization");

  return (
    <div className="animate-fade-up">
      <AutoRefresh seconds={30} />
      <PageHeader
        title="Seat Board"
        description="Who's on Claude right now, which seats are sitting idle, and who's waiting for one."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile
          label="Team weekly limit used"
          value={avgWeekUsed === null ? "–" : `${avgWeekUsed}%`}
          hint={`Average of ${weekly.length} of ${seats.length} seats reporting${staleSeats ? ` · ${staleSeats} out of date` : ""}`}
          icon={Gauge}
          tone="violet"
        />
        <StatTile label="Active now" value={active} hint="Claude Code session in the last 30 min" icon={Activity} tone="green" />
        <StatTile label="Idle 1d+" value={idle} hint="Good candidates to borrow" icon={Moon} tone="amber" />
        <StatTile label="Without a seat" value={seatless.length} hint={`${waitingIds.size} waiting right now`} icon={Users} tone="rose" />
      </div>

      {/* ── Your status ─────────────────────────────────────── */}
      <Card className="mt-6 overflow-hidden">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <Avatar user={me} size="lg" />
          <div className="min-w-0 flex-1">
            {me.heldSeat ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-zinc-900">You&apos;re on {me.heldSeat.label}</span>
                  <PresenceBadge presence={mePresence} />
                  {myLimit ? <Badge tone="rose">Limit reached</Badge> : null}
                </div>
                <p className="mt-0.5 text-sm text-zinc-500">
                  {me.hookKeyHash
                    ? "Hit your usage limit? Let the team know so nobody asks you for the seat."
                    : "Connect Claude Code so the board can show when you're active."}
                </p>
                <UsageMeters usage={myUsage} now={now} className="mt-3 max-w-md" />
              </>
            ) : myOpen ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-zinc-900">
                    Your request for {seats.find((s) => s.id === myOpen.seatId)?.label}
                  </span>
                  <RequestStatusBadge status={myOpen.status} />
                </div>
                <p className="mt-0.5 text-sm text-zinc-500">You&apos;ll get a Slack message as soon as anything changes.</p>
              </>
            ) : (
              <>
                <div className="font-medium text-zinc-900">You don&apos;t have a seat right now</div>
                <p className="mt-0.5 text-sm text-zinc-500">
                  Pick an idle seat below. The owner gets a one-click Slack prompt, and an admin steps in if they don&apos;t answer.
                </p>
              </>
            )}
            {myOtherAccount ? (
              <AccountNote tone="amber" className="mt-3 max-w-xl">
                Claude Code on your laptop is signed in as <b>{myOtherAccount}</b>, not your own account.{" "}
                {myOtherOwner
                  ? `Its activity and limits show on ${firstName(myOtherOwner)}'s card, not yours.`
                  : "That account isn't on Seat Board, so its limits aren't shown. Ask an admin to link it."}
              </AccountNote>
            ) : null}
            {onOtherOrg(me, team) ? (
              <AccountNote tone="amber" className="mt-3 max-w-xl">
                Your Claude Code reports limits from {orgName(me.claudeOrgName)}, not the team&apos;s {orgName(team!.name)}, so they
                aren&apos;t shown. Check <span className="font-mono">/status</span> in Claude Code and sign in to the team org.
              </AccountNote>
            ) : null}
            {scriptsOutdated(me) ? (
              <AccountNote tone="blue" className="mt-3 max-w-xl">
                Your Seat Board scripts are out of date.{" "}
                <Link href="/setup" className="font-medium underline">
                  Update them
                </Link>{" "}
                (one copy-paste, no new key).
              </AccountNote>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-2">
            {me.heldSeat && !me.hookKeyHash ? (
              <Link href="/setup" className={buttonClass("primary", "md")}>
                <Plug className="size-4" /> Connect Claude Code
              </Link>
            ) : null}
            {me.heldSeat ? (
              <ActionForm action={toggleLimitReached}>
                <input type="hidden" name="on" value={myLimit ? "0" : "1"} />
                <SubmitButton variant={myLimit ? "secondary" : "danger"} icon={<Zap className="size-4" />}>
                  {myLimit ? "Clear limit badge" : "I hit my limit"}
                </SubmitButton>
              </ActionForm>
            ) : myOpen ? (
              <Link href="/requests" className={buttonClass("secondary", "md")}>
                View request
              </Link>
            ) : null}
          </div>
        </div>
      </Card>

      {/* ── Seats ───────────────────────────────────────────── */}
      <SectionTitle title="Seats" count={seats.length} description="Sorted by seat. Idle seats are the best ones to ask for." />
      {seats.length === 0 ? (
        <EmptyState icon={Armchair} title="No seats yet" description="An admin can add your team's Claude seats from the Admin page." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {seats.map((seat) => {
            const req = requestBySeat.get(seat.id);
            const mine = seat.holderId === me.id;
            const isBest = bestPick?.id === seat.id;
            const borrowed = seat.homeOwner && seat.holderId !== seat.homeOwnerId;
            return (
              <Card
                key={seat.id}
                className={cn(
                  "relative flex flex-col p-5 transition hover:shadow-md hover:shadow-zinc-950/[0.04]",
                  mine && "ring-2 ring-brand-500/60",
                  isBest && "ring-2 ring-emerald-500/50",
                )}
              >
                {isBest ? (
                  <div className="absolute -top-2.5 left-5 flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                    <Sparkles className="size-3" /> Best pick
                  </div>
                ) : null}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">{seat.label}</span>
                  {seat.holder ? <PresenceBadge presence={seat.presence} /> : <Badge tone="violet">Unassigned</Badge>}
                </div>

                <div className="mt-4 flex items-center gap-3">
                  {seat.holder ? (
                    <Avatar user={seat.holder} />
                  ) : (
                    <div className="grid size-10 place-items-center rounded-full border-2 border-dashed border-zinc-200 text-zinc-300">
                      <Armchair className="size-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-medium text-zinc-900">
                      {seat.holder ? (
                        <Link href={`/people/${seat.holder.id}`} className="hover:underline">
                          {displayName(seat.holder)}
                        </Link>
                      ) : (
                        "Free seat"
                      )}
                      {mine ? <span className="ml-1.5 text-xs font-normal text-brand-600">(you)</span> : null}
                    </div>
                    <div className="truncate text-[13px] text-zinc-500">{seat.holder?.email ?? "Ask an admin to assign it"}</div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-zinc-500">
                  {seat.holder ? (
                    <span className="flex items-center gap-1.5">
                      <Clock className="size-3.5" /> Last active {timeAgo(seat.presence.lastPingAt, now)}
                    </span>
                  ) : null}
                  {borrowed ? (
                    <span className="flex items-center gap-1.5">
                      <ArrowRightLeft className="size-3.5" /> Borrowed from {firstName(seat.homeOwner!)}
                    </span>
                  ) : null}
                  {seat.holder && (limitReported(seat.holder, now) || (seat.usage && limitExhausted(seat.usage))) ? (
                    <Badge tone="rose">Limit reached</Badge>
                  ) : null}
                </div>

                {seat.usage ? <UsageMeters usage={seat.usage} now={now} className="mt-4" /> : null}

                {seat.holder && onOtherAccount(seat.holder) ? (
                  <AccountNote tone="amber" className="mt-3">
                    {firstName(seat.holder)}'s laptop is signed in to Claude as <b>{seat.holder.claudeAccountEmail}</b>
                  </AccountNote>
                ) : null}
                {seat.holder && onOtherOrg(seat.holder, team) ? (
                  <AccountNote tone="amber" className="mt-3">
                    {firstName(seat.holder)}&apos;s Claude Code reports limits from {orgName(seat.holder.claudeOrgName)}, not the team&apos;s
                    org, so they aren&apos;t shown
                  </AccountNote>
                ) : null}
                {seat.holder && scriptsOutdated(seat.holder) ? (
                  <div className="mt-2 text-[11px] text-zinc-400">Old Seat Board scripts, numbers may lag · update from Setup</div>
                ) : null}
                {seat.holder?.lastReporter && seat.holder.lastReporterId !== seat.holder.id ? (
                  <AccountNote tone="blue" className="mt-3">
                    This account was last used from {firstName(seat.holder.lastReporter)}'s laptop ·{" "}
                    {timeAgo(latest(seat.holder.lastPingAt, seat.holder.usageReportedAt), now)}
                  </AccountNote>
                ) : null}

                <div className="mt-5 flex flex-1 items-end">
                  {mine ? (
                    <div className="w-full rounded-lg bg-brand-50 px-3 py-2 text-center text-[13px] font-medium text-brand-700">
                      This is your seat
                    </div>
                  ) : req ? (
                    <div className="flex w-full items-center justify-between gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-[13px] text-zinc-600">
                      <span className="truncate">Requested by {firstName(req.requester)}</span>
                      <RequestStatusBadge status={req.status} />
                    </div>
                  ) : canBorrow ? (
                    <RequestDialog
                      seatId={seat.id}
                      seatLabel={seat.label}
                      holderName={seat.holder ? firstName(seat.holder) : null}
                      highlight={isBest}
                    />
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── People without a seat ──────────────────────────── */}
      <SectionTitle title="People without a seat" count={seatless.length} />
      {seatless.length === 0 ? (
        <EmptyState icon={Users} title="Everyone has a seat" description="Nice. Nobody is blocked right now." />
      ) : (
        <Card className="divide-y divide-zinc-100">
          {seatless.map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-5 py-3">
              <Avatar user={u} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-zinc-900">
                  <Link href={`/people/${u.id}`} className="hover:underline">
                    {displayName(u)}
                  </Link>
                  {u.id === me.id ? <span className="ml-1.5 text-xs font-normal text-brand-600">(you)</span> : null}
                </div>
                <div className="truncate text-xs text-zinc-500">{u.email}</div>
              </div>
              {onOtherAccount(u) ? (
                <Badge tone="amber">
                  On Claude as <span className="font-mono">{u.claudeAccountEmail}</span>
                </Badge>
              ) : null}
              {onOtherOrg(u, team) ? <Badge tone="amber">Other Claude org</Badge> : null}
              {waitingIds.has(u.id) ? (
                <Badge tone="violet" dot pulse>
                  Waiting for a seat
                </Badge>
              ) : (
                <span className="text-xs text-zinc-400">Not requesting</span>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
