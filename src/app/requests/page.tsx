import { Check, Hand, Inbox, RotateCcw, Send, X } from "lucide-react";
import { cancelMyRequest, respondToRequest, returnSeat } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Avatar, Card, EmptyState, PageHeader, RequestStatusBadge, SectionTitle } from "@/components/ui";
import { prisma } from "@/lib/db";
import { displayName, firstName, timeAgo } from "@/lib/format";
import { escalateStale, OWNER_ACTIONABLE } from "@/lib/requests";
import { requireUser } from "@/lib/session";

export default async function RequestsPage() {
  const me = await requireUser();
  await escalateStale();

  const include = { requester: true, owner: true, seat: true } as const;
  const [incoming, lentOut, mine] = await Promise.all([
    prisma.seatRequest.findMany({
      where: { ownerId: me.id, status: { in: OWNER_ACTIONABLE } },
      include,
      orderBy: { createdAt: "asc" },
    }),
    prisma.seatRequest.findMany({
      where: { ownerId: me.id, status: { in: ["OWNER_RELEASED", "REASSIGNED", "RETURN_PENDING"] } },
      include,
      orderBy: { createdAt: "desc" },
    }),
    prisma.seatRequest.findMany({ where: { requesterId: me.id }, include, orderBy: { createdAt: "desc" }, take: 15 }),
  ]);

  const now = new Date();

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Requests"
        description="Answer people who want to borrow your seat, and keep track of the seats you've asked for."
      />

      <SectionTitle title="Needs your answer" count={incoming.length} />
      {incoming.length === 0 ? (
        <EmptyState icon={Inbox} title="Nothing to answer" description="When someone asks for your seat, it shows up here and in Slack." />
      ) : (
        <div className="space-y-3">
          {incoming.map((r) => (
            <Card key={r.id} className="p-5 ring-2 ring-brand-500/30">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <Avatar user={r.requester} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-zinc-900">
                      {displayName(r.requester)} wants to borrow {r.seat.label}
                    </span>
                    <RequestStatusBadge status={r.status} perspective="owner" />
                  </div>
                  <div className="mt-0.5 text-[13px] text-zinc-500">Asked {timeAgo(r.createdAt, now)}</div>
                  {r.note ? (
                    <blockquote className="mt-3 rounded-lg border-l-2 border-brand-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
                      {r.note}
                    </blockquote>
                  ) : null}
                </div>
                <ActionForm action={respondToRequest} className="flex shrink-0 gap-2">
                  <input type="hidden" name="requestId" value={r.id} />
                  <SubmitButton name="decision" value="decline" variant="secondary" icon={<Hand className="size-4" />}>
                    I need it
                  </SubmitButton>
                  <SubmitButton name="decision" value="release" variant="success" icon={<Check className="size-4" />}>
                    Release seat
                  </SubmitButton>
                </ActionForm>
              </div>
            </Card>
          ))}
        </div>
      )}

      {lentOut.length > 0 ? (
        <>
          <SectionTitle title="Your seat, lent out" />
          <div className="space-y-3">
            {lentOut.map((r) => (
              <Card key={r.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
                <Avatar user={r.requester} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-zinc-900">
                      {r.seat.label} → {displayName(r.requester)}
                    </span>
                    <RequestStatusBadge status={r.status} perspective="owner" />
                  </div>
                  <div className="mt-0.5 text-[13px] text-zinc-500">
                    {r.reassignedAt ? `Lent ${timeAgo(r.reassignedAt, now)}` : "Waiting for an admin to switch it"}
                  </div>
                </div>
                {r.status === "REASSIGNED" ? (
                  <ActionForm action={returnSeat}>
                    <input type="hidden" name="requestId" value={r.id} />
                    <SubmitButton variant="secondary" icon={<RotateCcw className="size-4" />}>
                      Ask for it back
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </Card>
            ))}
          </div>
        </>
      ) : null}

      <SectionTitle title="Your requests" count={mine.length} />
      {mine.length === 0 ? (
        <EmptyState icon={Send} title="You haven't requested a seat" description="Go to the Board and pick an idle seat." />
      ) : (
        <Card className="divide-y divide-zinc-100">
          {mine.map((r) => (
            <div key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-zinc-900">
                    {r.seat.label}
                    {r.owner ? <span className="font-normal text-zinc-500"> from {firstName(r.owner)}</span> : null}
                  </span>
                  <RequestStatusBadge status={r.status} />
                </div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  Requested {timeAgo(r.createdAt, now)}
                  {r.note ? ` · "${r.note}"` : ""}
                </div>
              </div>
              {["PENDING_OWNER", "OWNER_RELEASED", "ESCALATED"].includes(r.status) ? (
                <ActionForm action={cancelMyRequest}>
                  <input type="hidden" name="requestId" value={r.id} />
                  <SubmitButton variant="ghost" size="sm" icon={<X className="size-3.5" />}>
                    Cancel
                  </SubmitButton>
                </ActionForm>
              ) : r.status === "REASSIGNED" ? (
                <ActionForm action={returnSeat}>
                  <input type="hidden" name="requestId" value={r.id} />
                  <SubmitButton variant="primary" size="sm" icon={<RotateCcw className="size-3.5" />}>
                    I&apos;m done, return seat
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
