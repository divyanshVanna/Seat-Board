const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const config = {
  appUrl: (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  timezone: process.env.TIMEZONE ?? "Asia/Kolkata",
  claudeAdminUrl: process.env.CLAUDE_ADMIN_URL ?? "https://claude.ai",
  escalateAfterMinutes: num(process.env.ESCALATE_AFTER_MINUTES, 15),
  activeWindowMinutes: num(process.env.ACTIVE_WINDOW_MINUTES, 30),
  limitBadgeHours: num(process.env.LIMIT_BADGE_HOURS, 5),
};

export const appUrl = (path = "/") => `${config.appUrl}${path}`;
