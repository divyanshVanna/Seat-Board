import type { PresenceKind } from "@prisma/client";
import { config } from "./config";

export type PresenceState = "active" | "recent" | "idle" | "never";

export interface Presence {
  state: PresenceState;
  lastPingAt: Date | null;
  idleDays: number;
}

export function presenceOf(
  u: { lastPingAt: Date | null; lastPingKind: PresenceKind | null },
  now = new Date(),
): Presence {
  if (!u.lastPingAt) return { state: "never", lastPingAt: null, idleDays: Infinity };
  const minutes = (now.getTime() - u.lastPingAt.getTime()) / 60_000;
  const idleDays = Math.floor(minutes / 1440);
  if (u.lastPingKind !== "SESSION_END" && minutes <= config.activeWindowMinutes) {
    return { state: "active", lastPingAt: u.lastPingAt, idleDays: 0 };
  }
  if (minutes <= 24 * 60) return { state: "recent", lastPingAt: u.lastPingAt, idleDays: 0 };
  return { state: "idle", lastPingAt: u.lastPingAt, idleDays };
}

export function limitReported(u: { limitHitAt: Date | null }, now = new Date()) {
  if (!u.limitHitAt) return false;
  return now.getTime() - u.limitHitAt.getTime() < config.limitBadgeHours * 3_600_000;
}

/** Higher = better candidate to borrow. */
export function idleScore(p: Presence) {
  if (p.state === "never") return 10_000;
  if (p.state === "idle") return 100 + p.idleDays;
  if (p.state === "recent") return 10;
  return 0;
}
