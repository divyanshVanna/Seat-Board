import type { Prisma, RequestStatus } from "@prisma/client";
import { prisma } from "./db";
import { appUrl, config } from "./config";
import { displayName as n, timeAgo } from "./format";
import { dmUser, notifyAdmins, ownerPromptBlocks } from "./slack";

export const OPEN_STATUSES: RequestStatus[] = [
  "PENDING_OWNER",
  "OWNER_RELEASED",
  "ESCALATED",
  "REASSIGNED",
  "RETURN_PENDING",
];
export const ADMIN_TASK_STATUSES: RequestStatus[] = ["OWNER_RELEASED", "ESCALATED", "RETURN_PENDING"];
export const OWNER_ACTIONABLE: RequestStatus[] = ["PENDING_OWNER", "ESCALATED"];
const CANCELLABLE: RequestStatus[] = ["PENDING_OWNER", "OWNER_RELEASED", "ESCALATED"];

export class RequestError extends Error {}

const STALE = "This request was already handled. Refresh to see the latest state.";

/** Moves a request only if it is still in one of the `from` states (safe against double clicks / races). */
async function transition(
  tx: Prisma.TransactionClient | typeof prisma,
  id: string,
  from: RequestStatus[],
  data: Prisma.SeatRequestUpdateManyMutationInput,
) {
  const res = await tx.seatRequest.updateMany({ where: { id, status: { in: from } }, data });
  if (res.count === 0) throw new RequestError(STALE);
}

const withPeople = { requester: true, owner: true, seat: true } as const;

export async function createSeatRequest(requesterId: string, seatId: string, note: string | null) {
  const requester = await prisma.user.findUniqueOrThrow({ where: { id: requesterId }, include: { heldSeat: true } });
  if (requester.heldSeat) {
    throw new RequestError("You already hold a seat. If you've hit your limit, ask an admin about extra usage.");
  }
  const seat = await prisma.seat.findUnique({ where: { id: seatId }, include: { holder: true } });
  if (!seat) throw new RequestError("Seat not found.");

  const [mine, onSeat] = await Promise.all([
    prisma.seatRequest.findFirst({ where: { requesterId, status: { in: OPEN_STATUSES } } }),
    prisma.seatRequest.findFirst({ where: { seatId, status: { in: OPEN_STATUSES } } }),
  ]);
  if (mine) throw new RequestError("You already have an open request. Cancel it before asking for another seat.");
  if (onSeat) throw new RequestError("Someone already has an open request for this seat.");

  const request = await prisma.seatRequest.create({
    data: {
      seatId,
      requesterId,
      ownerId: seat.holderId,
      status: seat.holder ? "PENDING_OWNER" : "OWNER_RELEASED",
      note,
    },
  });

  if (seat.holder) {
    await dmUser(
      seat.holder,
      `${n(requester)} would like to borrow ${seat.label}.`,
      ownerPromptBlocks({
        requestId: request.id,
        requester: n(requester),
        seat: seat.label,
        note,
        url: appUrl("/requests"),
      }),
    );
  } else {
    await notifyAdmins(
      `🪑 *${n(requester)}* requested *${seat.label}* (currently unassigned). ` +
        `Assign it in Claude admin, then mark it done: ${appUrl("/admin")}`,
    );
  }
  return request;
}

export async function ownerRespond(requestId: string, ownerId: string, decision: "release" | "decline") {
  const req = await prisma.seatRequest.findUnique({ where: { id: requestId }, include: withPeople });
  if (!req || req.ownerId !== ownerId || !req.owner) throw new RequestError("This request isn't addressed to you.");
  const now = new Date();

  if (decision === "release") {
    await transition(prisma, requestId, OWNER_ACTIONABLE, { status: "OWNER_RELEASED", ownerRespondedAt: now });
    await notifyAdmins(
      `✅ *${n(req.owner)}* released *${req.seat.label}* for *${n(req.requester)}*. ` +
        `Switch the seat in Claude admin, then mark it done: ${appUrl("/admin")}`,
    );
    await dmUser(
      req.requester,
      `${n(req.owner)} agreed to lend you ${req.seat.label}. An admin will switch it over shortly.`,
    );
  } else {
    await transition(prisma, requestId, OWNER_ACTIONABLE, {
      status: "OWNER_DECLINED",
      ownerRespondedAt: now,
      closedAt: now,
    });
    await dmUser(
      req.requester,
      `${n(req.owner)} needs ${req.seat.label} right now. Try another idle seat: ${appUrl("/")}`,
    );
  }
  return { ...req, decision };
}

export async function cancelRequest(requestId: string, actorId: string, isAdmin: boolean) {
  const req = await prisma.seatRequest.findUnique({ where: { id: requestId }, include: withPeople });
  if (!req) throw new RequestError("Request not found.");
  if (!isAdmin && req.requesterId !== actorId) throw new RequestError("Only the requester or an admin can cancel.");
  const now = new Date();
  await transition(prisma, requestId, CANCELLABLE, { status: "CANCELLED", closedAt: now });
  if (isAdmin && req.requesterId !== actorId) {
    await dmUser(req.requester, `Your request for ${req.seat.label} was closed by an admin.`);
  }
}

export async function adminMarkReassigned(requestId: string) {
  const req = await prisma.seatRequest.findUnique({
    where: { id: requestId },
    include: { requester: { include: { heldSeat: true } }, owner: true, seat: true },
  });
  if (!req) throw new RequestError("Request not found.");
  if (req.requester.heldSeat) throw new RequestError(`${n(req.requester)} already holds ${req.requester.heldSeat.label}.`);

  await prisma.$transaction(async (tx) => {
    await transition(tx, requestId, ["OWNER_RELEASED", "ESCALATED"], { status: "REASSIGNED", reassignedAt: new Date() });
    await tx.seat.update({ where: { id: req.seatId }, data: { holderId: req.requesterId } });
  });

  await dmUser(
    req.requester,
    `You're on ${req.seat.label} now. Open Claude Code and sign in with your own account. ` +
      `When you're done, hit "Return seat" on ${appUrl("/requests")}.`,
  );
  if (req.owner) {
    await dmUser(req.owner, `${req.seat.label} is now lent to ${n(req.requester)}. You'll get it back when they return it.`);
  }
}

export async function requestReturn(requestId: string, actorId: string, isAdmin: boolean) {
  const req = await prisma.seatRequest.findUnique({ where: { id: requestId }, include: withPeople });
  if (!req) throw new RequestError("Request not found.");
  if (!isAdmin && actorId !== req.requesterId && actorId !== req.ownerId) {
    throw new RequestError("Only the borrower, the owner or an admin can return this seat.");
  }
  await transition(prisma, requestId, ["REASSIGNED"], { status: "RETURN_PENDING", returnRequestedAt: new Date() });
  await notifyAdmins(
    `↩️ *${req.seat.label}* is ready to go back to *${req.owner ? n(req.owner) : "the pool"}* ` +
      `(borrowed by ${n(req.requester)}). Switch it in Claude admin, then mark it done: ${appUrl("/admin")}`,
  );
}

export async function adminMarkReturned(requestId: string) {
  const req = await prisma.seatRequest.findUnique({
    where: { id: requestId },
    include: { requester: true, owner: { include: { heldSeat: true } }, seat: true },
  });
  if (!req) throw new RequestError("Request not found.");
  const backTo = req.owner && !req.owner.heldSeat ? req.owner : null;
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await transition(tx, requestId, ["RETURN_PENDING"], { status: "RETURNED", returnedAt: now, closedAt: now });
    await tx.seat.update({ where: { id: req.seatId }, data: { holderId: backTo?.id ?? null } });
  });

  if (backTo) await dmUser(backTo, `${req.seat.label} is back with you. Thanks for lending it!`);
  await dmUser(req.requester, `${req.seat.label} has been returned. Thanks!`);
}

/** Idempotent: safe to call from cron and from page loads at the same time. */
export async function escalateStale(minutes = config.escalateAfterMinutes) {
  const cutoff = new Date(Date.now() - minutes * 60_000);
  const stale = await prisma.seatRequest.findMany({
    where: { status: "PENDING_OWNER", createdAt: { lt: cutoff } },
    include: withPeople,
  });
  let escalated = 0;
  for (const req of stale) {
    const res = await prisma.seatRequest.updateMany({
      where: { id: req.id, status: "PENDING_OWNER" },
      data: { status: "ESCALATED", escalatedAt: new Date() },
    });
    if (res.count === 0) continue;
    escalated++;
    const owner = req.owner;
    await notifyAdmins(
      `⏰ *${owner ? n(owner) : "The owner"}* didn't answer within ${minutes} min. ` +
        `*${n(req.requester)}* is waiting for *${req.seat.label}*. ` +
        `Owner last active: ${timeAgo(owner?.lastPingAt)}. Decide here: ${appUrl("/admin")}`,
    );
  }
  return escalated;
}
