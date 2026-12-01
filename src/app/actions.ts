"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { prisma } from "@/lib/db";
import { newHookKey } from "@/lib/hook-key";
import {
  adminMarkReassigned,
  adminMarkReturned,
  cancelRequest,
  createSeatRequest,
  OPEN_STATUSES,
  ownerRespond,
  RequestError,
  requestReturn,
} from "@/lib/requests";
import { actionUser } from "@/lib/session";

async function run(fn: () => Promise<string | ActionResult>): Promise<ActionResult> {
  try {
    const out = await fn();
    revalidatePath("/", "layout");
    return typeof out === "string" ? { ok: true, message: out } : out;
  } catch (err) {
    if (err instanceof RequestError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// ── Members ───────────────────────────────────────────────────
export async function requestSeat(_: ActionResult, f: FormData) {
  return run(async () => {
    const me = await actionUser();
    const note = str(f, "note").slice(0, 280) || null;
    await createSeatRequest(me.id, str(f, "seatId"), note);
    return "Request sent. You'll be notified as soon as the owner answers.";
  });
}

export async function respondToRequest(_: ActionResult, f: FormData) {
  return run(async () => {
    const me = await actionUser();
    const decision = str(f, "decision") === "release" ? "release" : "decline";
    await ownerRespond(str(f, "requestId"), me.id, decision);
    return decision === "release" ? "Thanks! An admin will move the seat over." : "Okay, you're keeping your seat.";
  });
}

export async function cancelMyRequest(_: ActionResult, f: FormData) {
  return run(async () => {
    const me = await actionUser();
    await cancelRequest(str(f, "requestId"), me.id, me.role === "ADMIN");
    return "Request cancelled.";
  });
}

export async function returnSeat(_: ActionResult, f: FormData) {
  return run(async () => {
    const me = await actionUser();
    await requestReturn(str(f, "requestId"), me.id, me.role === "ADMIN");
    return "Return requested. An admin will switch the seat back.";
  });
}

export async function toggleLimitReached(_: ActionResult, f: FormData) {
  return run(async () => {
    const me = await actionUser();
    const on = str(f, "on") === "1";
    await prisma.user.update({ where: { id: me.id }, data: { limitHitAt: on ? new Date() : null } });
    return on ? "Marked as limit reached. The team can see it on the board." : "Limit badge cleared.";
  });
}

export async function generateHookKey(_: ActionResult): Promise<ActionResult> {
  return run(async () => {
    const me = await actionUser();
    const { key, hash, hint } = newHookKey();
    await prisma.user.update({ where: { id: me.id }, data: { hookKeyHash: hash, hookKeyHint: hint } });
    return { ok: true, message: "New key created. Any old key stopped working.", data: { key } };
  });
}

// ── Admin ─────────────────────────────────────────────────────
export async function adminReassignDone(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    await adminMarkReassigned(str(f, "requestId"));
    return "Marked as reassigned. Both people were notified.";
  });
}

export async function adminReturnDone(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    await adminMarkReturned(str(f, "requestId"));
    return "Seat returned to its owner.";
  });
}

export async function adminCreateSeat(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    const label = str(f, "label").slice(0, 40);
    if (!label) throw new RequestError("Give the seat a name.");
    const exists = await prisma.seat.findUnique({ where: { label } });
    if (exists) throw new RequestError("A seat with this name already exists.");
    await prisma.seat.create({ data: { label } });
    return `${label} added.`;
  });
}

export async function adminDeleteSeat(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    const seatId = str(f, "seatId");
    const open = await prisma.seatRequest.count({ where: { seatId, status: { in: OPEN_STATUSES } } });
    if (open) throw new RequestError("This seat has open requests. Resolve them first.");
    await prisma.seat.delete({ where: { id: seatId } });
    return "Seat removed.";
  });
}

export async function adminAssignSeat(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    const seatId = str(f, "seatId");
    const userId = str(f, "userId") || null;

    const loan = await prisma.seatRequest.count({
      where: { seatId, status: { in: ["REASSIGNED", "RETURN_PENDING"] } },
    });
    if (loan) throw new RequestError("This seat is on loan right now. Finish the return first.");

    if (userId) {
      const other = await prisma.seat.findFirst({
        where: { id: { not: seatId }, OR: [{ holderId: userId }, { homeOwnerId: userId }] },
      });
      if (other) throw new RequestError(`That person is already on ${other.label}. Unassign them there first.`);
    }
    await prisma.seat.update({ where: { id: seatId }, data: { holderId: userId, homeOwnerId: userId } });
    return userId ? "Seat assigned. Mirror the same change in Claude admin." : "Seat unassigned.";
  });
}

const AddMember = z.object({ email: z.email(), name: z.string().max(80).optional() });

export async function adminAddMember(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    const parsed = AddMember.safeParse({ email: str(f, "email").toLowerCase(), name: str(f, "name") || undefined });
    if (!parsed.success) throw new RequestError("Enter a valid email.");
    await prisma.user.upsert({
      where: { email: parsed.data.email },
      create: { email: parsed.data.email, name: parsed.data.name },
      update: parsed.data.name ? { name: parsed.data.name } : {},
    });
    return `${parsed.data.email} added. They can sign in with Google.`;
  });
}

export async function adminSetRole(_: ActionResult, f: FormData) {
  return run(async () => {
    const me = await actionUser({ admin: true });
    const userId = str(f, "userId");
    const role = str(f, "role") === "ADMIN" ? "ADMIN" : "MEMBER";
    if (userId === me.id && role !== "ADMIN") throw new RequestError("You can't remove your own admin role.");
    await prisma.user.update({ where: { id: userId }, data: { role } });
    return role === "ADMIN" ? "Promoted to admin." : "Admin role removed.";
  });
}

/** Link a Claude account email that reported in to a person (when it differs from their Seat Board email). */
export async function adminLinkClaudeAccount(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    const email = str(f, "email").toLowerCase();
    const userId = str(f, "userId");
    if (!email || !userId) throw new RequestError("Pick the person this Claude account belongs to.");

    const clash = await prisma.user.findFirst({
      where: { id: { not: userId }, OR: [{ claudeEmail: email }, { email, claudeEmail: null }] },
    });
    if (clash) throw new RequestError(`${email} already belongs to ${clash.name ?? clash.email}.`);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new RequestError("That person no longer exists.");
    await prisma.$transaction([
      // Their own email stays the default when it's the same address
      prisma.user.update({ where: { id: userId }, data: { claudeEmail: email === user.email ? null : email } }),
      prisma.unknownClaudeAccount.deleteMany({ where: { email } }),
    ]);
    return `${email} linked to ${user.name ?? user.email}. New activity and limits from it go to their card.`;
  });
}

export async function adminDismissClaudeAccount(_: ActionResult, f: FormData) {
  return run(async () => {
    await actionUser({ admin: true });
    await prisma.unknownClaudeAccount.deleteMany({ where: { email: str(f, "email").toLowerCase() } });
    return "Removed from the list. It shows up again if that account reports in.";
  });
}

export async function adminCloseRequest(_: ActionResult, f: FormData) {
  return run(async () => {
    const me = await actionUser({ admin: true });
    await cancelRequest(str(f, "requestId"), me.id, true);
    return "Request closed.";
  });
}
