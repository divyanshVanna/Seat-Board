import { config } from "./config";

export interface LimitWindow {
  /** 0–100, how much is left in this window */
  leftPct: number;
  resetsAt: Date | null;
  /** The window's reset time has passed since the last report, so it's full again. */
  refreshed: boolean;
}

export interface Usage {
  fiveHour: LimitWindow | null;
  week: LimitWindow | null;
  reportedAt: Date | null;
}

type UsageFields = {
  fiveHourUsedPct: number | null;
  fiveHourResetsAt: Date | null;
  weekUsedPct: number | null;
  weekResetsAt: Date | null;
  usageReportedAt: Date | null;
};

function window(usedPct: number | null, resetsAt: Date | null, now: Date): LimitWindow | null {
  if (usedPct === null) return null;
  if (resetsAt && resetsAt.getTime() <= now.getTime()) {
    return { leftPct: 100, resetsAt: null, refreshed: true };
  }
  return { leftPct: Math.max(0, Math.min(100, Math.round(100 - usedPct))), resetsAt, refreshed: false };
}

export function usageOf(u: UsageFields, now = new Date()): Usage {
  return {
    fiveHour: window(u.fiveHourUsedPct, u.fiveHourResetsAt, now),
    week: window(u.weekUsedPct, u.weekResetsAt, now),
    reportedAt: u.usageReportedAt,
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
