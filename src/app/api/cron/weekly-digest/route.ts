import { formatTokens, weeklyDigest } from "@/lib/analytics";
import { appUrl, config } from "@/lib/config";
import { notifyAdmins, slackEnabled } from "@/lib/slack";

export const dynamic = "force-dynamic";

/**
 * Weekly summary of last Monday–Sunday, posted to the admin Slack channel.
 * Schedule: Mondays (Cloud Scheduler). Auth like /api/cron/escalate.
 * `?dry=1` returns the text without posting.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("CRON_SECRET not set", { status: 500 });
  const ok = req.headers.get("authorization") === `Bearer ${secret}` || req.headers.get("x-cron-secret") === secret;
  if (!ok) return new Response("unauthorized", { status: 401 });

  const w = await weeklyDigest();
  const d = (x: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: config.timezone, day: "numeric", month: "short" }).format(x);
  const lines = [
    `*Seat Board · week of ${d(w.from)} – ${d(new Date(w.to.getTime() - 1))}*`,
    `• ${w.prompts} prompts, ${formatTokens(w.tokens)} tokens, ${w.activePeople} people active`,
    w.top.length ? `• Most active: ${w.top.map((p) => `${p.name} (${p.prompts})`).join(", ")}` : "• No activity recorded",
    w.hits.length ? `• Limit hits: ${w.hits.map((h) => `${h.name} (${h.window === "five_hour" ? "5h" : "weekly"})`).join(", ")}` : "• No limit hits",
    w.idleSeats.length ? `• Seats not used all week: ${w.idleSeats.map((s) => `${s.seat} (${s.holder})`).join(", ")}` : "• Every seat was used",
    `<${appUrl("/analytics")}|Open analytics>`,
  ];
  const text = lines.join("\n");

  const dry = new URL(req.url).searchParams.get("dry") === "1";
  if (!dry && slackEnabled()) await notifyAdmins(text);
  return Response.json({ posted: !dry && slackEnabled(), text });
}
