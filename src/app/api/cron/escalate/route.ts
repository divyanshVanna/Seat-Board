import { pruneAnalytics } from "@/lib/analytics-ingest";
import { escalateStale } from "@/lib/requests";

export const dynamic = "force-dynamic";

/**
 * Run every few minutes (Cloud Scheduler, Vercel Cron, or `curl` from any scheduler).
 * Secret goes in `Authorization: Bearer <secret>`, or in `x-cron-secret` when the
 * Authorization header is taken by the platform (e.g. Cloud Scheduler's OIDC token on Cloud Run).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("CRON_SECRET not set", { status: 500 });
  const ok =
    req.headers.get("authorization") === `Bearer ${secret}` || req.headers.get("x-cron-secret") === secret;
  if (!ok) return new Response("unauthorized", { status: 401 });
  const escalated = await escalateStale();
  const pruned = await pruneAnalytics().catch(() => 0);
  return Response.json({ escalated, pruned });
}
