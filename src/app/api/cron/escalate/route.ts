import { escalateStale } from "@/lib/requests";

export const dynamic = "force-dynamic";

/** Run every few minutes (Vercel Cron, GitHub Actions, or `curl` from any scheduler). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("CRON_SECRET not set", { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("unauthorized", { status: 401 });
  const escalated = await escalateStale();
  return Response.json({ escalated });
}
