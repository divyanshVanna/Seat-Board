export function timeAgo(date: Date | null | undefined, now = new Date()) {
  if (!date) return "never";
  const s = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return `${Math.round(d / 30)}mo ago`;
}

export const displayName = (u: { name: string | null; email: string }) => u.name ?? u.email.split("@")[0];

export const firstName = (u: { name: string | null; email: string }) => displayName(u).split(" ")[0];
