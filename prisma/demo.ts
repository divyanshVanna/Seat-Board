/**
 * Fills the database with a realistic demo team (11 people, 6 seats, 14 days of activity).
 * For local testing only:  npm run db:demo
 */
import { PrismaClient, type PresenceKind } from "@prisma/client";

const prisma = new PrismaClient();
const H = 3_600_000;
const D = 24 * H;

const people = [
  { name: "Admin", email: "admin@demo.local", role: "ADMIN" as const },
  { name: "Aarav Sharma", email: "aarav@demo.local" },
  { name: "Priya Patel", email: "priya@demo.local" },
  { name: "Rohan Mehta", email: "rohan@demo.local" },
  { name: "Ishita Verma", email: "ishita@demo.local" },
  { name: "Kabir Singh", email: "kabir@demo.local" },
  { name: "Neha Gupta", email: "neha@demo.local" },
  { name: "Vikram Rao", email: "vikram@demo.local" },
  { name: "Sneha Iyer", email: "sneha@demo.local" },
  { name: "Arjun Nair", email: "arjun@demo.local" },
  { name: "Meera Joshi", email: "meera@demo.local" },
];

// seat holder email → [last ping ms ago, last kind, active days in last 14]
const seats: Array<[string, string, number, PresenceKind, number]> = [
  ["Seat 1", "aarav@demo.local", 5 * 60_000, "PROMPT", 13],
  ["Seat 2", "priya@demo.local", 3 * H, "SESSION_END", 10],
  ["Seat 3", "rohan@demo.local", 4 * D, "SESSION_END", 2],
  ["Seat 4", "ishita@demo.local", 12 * 60_000, "PROMPT", 12],
  ["Seat 5", "kabir@demo.local", 9 * D, "SESSION_END", 1],
  ["Seat 6", "neha@demo.local", 20 * H, "SESSION_END", 7],
];

async function main() {
  await prisma.presenceEvent.deleteMany();
  await prisma.seatRequest.deleteMany();
  await prisma.seat.deleteMany();
  await prisma.user.deleteMany({ where: { email: { endsWith: "@demo.local" } } });

  const users = new Map<string, string>();
  for (const p of people) {
    const u = await prisma.user.create({ data: { name: p.name, email: p.email, role: p.role ?? "MEMBER" } });
    users.set(p.email, u.id);
  }

  const now = Date.now();
  for (const [label, email, ago, kind, activeDays] of seats) {
    const userId = users.get(email)!;
    await prisma.user.update({
      where: { id: userId },
      data: { lastPingAt: new Date(now - ago), lastPingKind: kind, hookKeyHint: "demo" },
    });
    await prisma.seat.create({ data: { label, holderId: userId, homeOwnerId: userId } });

    // Spread `activeDays` across the last 14 days, ending at the last ping
    const events = [];
    for (let d = 0; d < activeDays; d++) {
      const base = now - ago - d * Math.floor((14 * D - ago) / Math.max(activeDays, 1));
      if (base < now - 14 * D) break;
      events.push(
        { userId, kind: "SESSION_START" as const, createdAt: new Date(base - 2 * H) },
        { userId, kind: "PROMPT" as const, createdAt: new Date(base - H) },
        { userId, kind: "SESSION_END" as const, createdAt: new Date(base) },
      );
    }
    await prisma.presenceEvent.createMany({ data: events });
  }

  // Plan limits as reported by each person's status line: [5h used %, 5h resets in, week used %, week resets in]
  const usage: Record<string, [number, number, number, number]> = {
    "aarav@demo.local": [62, 2.2 * H, 71, 3 * D],
    "priya@demo.local": [18, 0.6 * H, 44, 5 * D],
    "rohan@demo.local": [0, -1 * H, 12, 2 * D], // 5h window already reset
    "ishita@demo.local": [100, 1.4 * H, 93, 1.5 * D], // maxed out
    "kabir@demo.local": [0, -5 * D, 3, 4 * D],
    "neha@demo.local": [35, 3.1 * H, 58, 6 * D],
  };
  for (const [email, [fiveUsed, fiveIn, weekUsed, weekIn]] of Object.entries(usage)) {
    await prisma.user.update({
      where: { id: users.get(email)! },
      data: {
        fiveHourUsedPct: fiveUsed,
        fiveHourResetsAt: new Date(now + fiveIn),
        weekUsedPct: weekUsed,
        weekResetsAt: new Date(now + weekIn),
        usageReportedAt: new Date(now - 10 * 60_000),
      },
    });
  }

  // Vikram is waiting on Rohan's idle seat
  const seat3 = await prisma.seat.findUniqueOrThrow({ where: { label: "Seat 3" } });
  await prisma.seatRequest.create({
    data: {
      seatId: seat3.id,
      requesterId: users.get("vikram@demo.local")!,
      ownerId: users.get("rohan@demo.local")!,
      status: "PENDING_OWNER",
      note: "Need it for the invoice export refactor, ~3 hours",
      createdAt: new Date(now - 4 * 60_000),
    },
  });

  // Sneha has asked several times this month → shows as "Needs a seat"
  for (let i = 1; i <= 3; i++) {
    await prisma.seatRequest.create({
      data: {
        seatId: seat3.id,
        requesterId: users.get("sneha@demo.local")!,
        ownerId: users.get("rohan@demo.local")!,
        status: "RETURNED",
        createdAt: new Date(now - i * 6 * D),
        reassignedAt: new Date(now - i * 6 * D + H),
        returnedAt: new Date(now - i * 6 * D + 4 * H),
        closedAt: new Date(now - i * 6 * D + 4 * H),
      },
    });
  }

  console.log("Demo data ready. Sign in as admin@demo.local (admin), vikram@demo.local, or rohan@demo.local.");
}

main().finally(() => prisma.$disconnect());
