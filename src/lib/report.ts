import { prisma } from "./db";
import { config } from "./config";

export type Recommendation = "core" | "underused" | "needs-seat" | null;

export interface UsageRow {
  userId: string;
  activeDays: number;
  sessions: number;
  requests30d: number;
  holdsSeat: boolean;
  recommendation: Recommendation;
}

const DAY = 86_400_000;

export async function utilization(days = 14) {
  const since = new Date(Date.now() - days * DAY);
  const [users, events, requests] = await Promise.all([
    prisma.user.findMany({ include: { heldSeat: true, homeSeat: true } }),
    prisma.presenceEvent.findMany({
      where: { createdAt: { gte: since } },
      select: { userId: true, kind: true, createdAt: true },
    }),
    prisma.seatRequest.findMany({
      where: { createdAt: { gte: new Date(Date.now() - 30 * DAY) } },
      select: { requesterId: true },
    }),
  ]);

  const dayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: config.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const daysByUser = new Map<string, Set<string>>();
  const sessionsByUser = new Map<string, number>();
  for (const e of events) {
    if (!daysByUser.has(e.userId)) daysByUser.set(e.userId, new Set());
    daysByUser.get(e.userId)!.add(dayKey.format(e.createdAt));
    if (e.kind === "SESSION_START") sessionsByUser.set(e.userId, (sessionsByUser.get(e.userId) ?? 0) + 1);
  }
  const reqByUser = new Map<string, number>();
  for (const r of requests) reqByUser.set(r.requesterId, (reqByUser.get(r.requesterId) ?? 0) + 1);

  const rows = new Map<string, UsageRow>();
  for (const u of users) {
    const activeDays = daysByUser.get(u.id)?.size ?? 0;
    const requests30d = reqByUser.get(u.id) ?? 0;
    // A borrower's activity counts toward their own needs, not the seat's home owner.
    const ownsSeat = Boolean(u.homeSeat ?? u.heldSeat);
    let recommendation: Recommendation = null;
    if (ownsSeat && activeDays >= Math.ceil(days * 0.4)) recommendation = "core";
    else if (ownsSeat && activeDays <= Math.floor(days * 0.15)) recommendation = "underused";
    else if (!ownsSeat && (requests30d >= 3 || activeDays >= Math.ceil(days * 0.3))) recommendation = "needs-seat";
    rows.set(u.id, {
      userId: u.id,
      activeDays,
      sessions: sessionsByUser.get(u.id) ?? 0,
      requests30d,
      holdsSeat: Boolean(u.heldSeat),
      recommendation,
    });
  }

  const all = [...rows.values()];
  const seatsNeeded = all.filter((r) => r.recommendation === "core" || r.recommendation === "needs-seat").length;
  return { rows, days, seatsNeeded };
}
