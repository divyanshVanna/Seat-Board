/**
 * End-to-end check of the seat request state machine against the real database.
 * Uses its own throwaway users/seat and cleans up afterwards.
 *   npm run test:flow
 */
import assert from "node:assert/strict";
import { prisma } from "../src/lib/db";
import {
  adminMarkReassigned,
  adminMarkReturned,
  cancelRequest,
  createSeatRequest,
  escalateStale,
  ownerRespond,
  RequestError,
  requestReturn,
} from "../src/lib/requests";

const TAG = "@flowtest.local";
let step = 0;
const ok = (msg: string) => console.log(`  ✔ ${++step}. ${msg}`);

async function expectError(fn: () => Promise<unknown>, contains: string) {
  try {
    await fn();
  } catch (err) {
    assert.ok(err instanceof RequestError, `expected RequestError, got ${err}`);
    assert.ok(err.message.includes(contains), `"${err.message}" should include "${contains}"`);
    return;
  }
  assert.fail(`expected an error containing "${contains}"`);
}

async function cleanup() {
  await prisma.seat.deleteMany({ where: { label: { startsWith: "FlowTest" } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: TAG } } });
}

async function main() {
  await cleanup();
  const [owner, borrower, other] = await Promise.all(
    ["owner", "borrower", "other"].map((n) => prisma.user.create({ data: { email: `${n}${TAG}`, name: n } })),
  );
  const seat = await prisma.seat.create({ data: { label: "FlowTest Seat", holderId: owner.id, homeOwnerId: owner.id } });
  const status = async (id: string) => (await prisma.seatRequest.findUniqueOrThrow({ where: { id } })).status;
  const holder = async () => (await prisma.seat.findUniqueOrThrow({ where: { id: seat.id } })).holderId;

  console.log("Happy path");
  const r1 = await createSeatRequest(borrower.id, seat.id, "need it");
  assert.equal(r1.status, "PENDING_OWNER");
  ok("borrower requests seat → PENDING_OWNER");

  await expectError(() => createSeatRequest(borrower.id, seat.id, null), "already have an open request");
  await expectError(() => createSeatRequest(other.id, seat.id, null), "already has an open request");
  ok("duplicate requests are rejected");

  await expectError(() => ownerRespond(r1.id, other.id, "release"), "isn't addressed to you");
  ok("only the owner can answer");

  await ownerRespond(r1.id, owner.id, "release");
  assert.equal(await status(r1.id), "OWNER_RELEASED");
  await expectError(() => ownerRespond(r1.id, owner.id, "release"), "already handled");
  ok("owner releases → OWNER_RELEASED (double click is safe)");

  await adminMarkReassigned(r1.id);
  assert.equal(await status(r1.id), "REASSIGNED");
  assert.equal(await holder(), borrower.id);
  ok("admin marks done → seat holder is now the borrower");

  await expectError(() => requestReturn(r1.id, other.id, false), "Only the borrower");
  await requestReturn(r1.id, borrower.id, false);
  assert.equal(await status(r1.id), "RETURN_PENDING");
  await adminMarkReturned(r1.id);
  assert.equal(await status(r1.id), "RETURNED");
  assert.equal(await holder(), owner.id);
  ok("return → admin done → seat back with owner");

  console.log("Escalation");
  const r2 = await createSeatRequest(other.id, seat.id, null);
  assert.equal(await escalateStale(15), 0);
  await prisma.seatRequest.update({ where: { id: r2.id }, data: { createdAt: new Date(Date.now() - 20 * 60_000) } });
  const [a, b] = await Promise.all([escalateStale(15), escalateStale(15)]);
  assert.equal(a + b, 1, "concurrent escalation must only fire once");
  assert.equal(await status(r2.id), "ESCALATED");
  ok("no answer for 20 min → ESCALATED exactly once (even with concurrent runs)");

  await ownerRespond(r2.id, owner.id, "decline");
  assert.equal(await status(r2.id), "OWNER_DECLINED");
  ok("owner can still answer after escalation (declined)");

  console.log("Cancel");
  const r3 = await createSeatRequest(other.id, seat.id, null);
  await expectError(() => cancelRequest(r3.id, borrower.id, false), "Only the requester");
  await cancelRequest(r3.id, other.id, false);
  assert.equal(await status(r3.id), "CANCELLED");
  ok("requester cancels; others can't");

  console.log("Guards");
  const seat2 = await prisma.seat.create({ data: { label: "FlowTest Seat 2" } });
  await expectError(() => createSeatRequest(owner.id, seat2.id, null), "already hold a seat");
  const r4 = await createSeatRequest(other.id, seat2.id, null);
  assert.equal(r4.status, "OWNER_RELEASED", "unassigned seat goes straight to admin");
  ok("seat holders can't borrow; unassigned seats go straight to admin");

  await cleanup();
  console.log(`\nAll ${step} checks passed.`);
}

main()
  .catch(async (err) => {
    console.error("\n✘ FAILED:", err);
    await cleanup().catch(() => {});
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
