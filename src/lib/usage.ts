import { config } from "./config";

export interface LimitWindow {
  /** 0–100, how much of this window is used. Same number claude.ai shows under Settings → Usage. */
  usedPct: number;
  /** 0–100, how much is left (100 − used) */
  leftPct: number;
  resetsAt: Date | null;
  /** The window's reset time has passed since the last report, so it's full again. */
  refreshed: boolean;
}

export interface Usage {
  fiveHour: LimitWindow | null;
  week: LimitWindow | null;
  reportedAt: Date | null;
  /**
   * The numbers are probably behind reality: the last report is old, or Claude Code was used after it
   * (e.g. in the VS Code panel, which never reports limits). Claude Code only refreshes them when
   * `claude` in a terminal gets a reply.
   */
  stale: boolean;
}

/** Limits older than this are shown as "may be out of date". */
export const STALE_AFTER_MINUTES = 20;
/** Activity this long after the last limit report means the numbers missed some usage. */
const USED_SINCE_MINUTES = 5;

type UsageFields = {
  fiveHourUsedPct: number | null;
  fiveHourResetsAt: Date | null;
  weekUsedPct: number | null;
  weekResetsAt: Date | null;
  usageReportedAt: Date | null;
  lastPingAt?: Date | null;
};

function window(usedPct: number | null, resetsAt: Date | null, now: Date): LimitWindow | null {
  if (usedPct === null) return null;
  if (resetsAt && resetsAt.getTime() <= now.getTime()) {
    return { usedPct: 0, leftPct: 100, resetsAt: null, refreshed: true };
  }
  const used = Math.max(0, Math.min(100, Math.round(usedPct)));
  return { usedPct: used, leftPct: 100 - used, resetsAt, refreshed: false };
}

export function usageOf(u: UsageFields, now = new Date()): Usage {
  const at = u.usageReportedAt;
  const stale = Boolean(
    at &&
      (now.getTime() - at.getTime() > STALE_AFTER_MINUTES * 60_000 ||
        (u.lastPingAt && u.lastPingAt.getTime() - at.getTime() > USED_SINCE_MINUTES * 60_000)),
  );
  return {
    fiveHour: window(u.fiveHourUsedPct, u.fiveHourResetsAt, now),
    week: window(u.weekUsedPct, u.weekResetsAt, now),
    reportedAt: at,
    stale,
  };
}

/** True when either window is used up right now. */
export function limitExhausted(u: Usage) {
  return (u.fiveHour?.leftPct ?? 100) <= 0 || (u.week?.leftPct ?? 100) <= 0;
}

export function formatReset(resetsAt: Date | null, now = new Date()) {
  if (!resetsAt) return null;
  const mins = Math.max(0, Math.round((resetsAt.getTime() - now.getTime()) / 60_000));
  if (mins < 60) return `resets in ${mins}m`;
  if (mins < 24 * 60) return `resets in ${Math.floor(mins / 60)}h ${mins % 60}m`;
  const when = new Intl.DateTimeFormat("en-IN", {
    timeZone: config.timezone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(resetsAt);
  return `resets ${when}`;
}

export function limitTone(leftPct: number): "green" | "amber" | "rose" {
  if (leftPct > 50) return "green";
  if (leftPct > 20) return "amber";
  return "rose";
}
