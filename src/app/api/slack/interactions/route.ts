import { prisma } from "@/lib/db";
import { ownerRespond, RequestError } from "@/lib/requests";
import { SLACK_ACTIONS, verifySlackSignature } from "@/lib/slack";

type InteractionPayload = {
  type: string;
  user: { id: string };
  response_url?: string;
  actions?: Array<{ action_id: string; value?: string }>;
};

async function replace(responseUrl: string | undefined, text: string) {
  if (!responseUrl) return;
  await fetch(responseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ replace_original: true, text }),
  }).catch(() => {});
}

/** Slack "Interactivity" request URL: <APP_URL>/api/slack/interactions */
export async function POST(req: Request) {
  const raw = await req.text();
  const ok = verifySlackSignature(
    raw,
    req.headers.get("x-slack-request-timestamp"),
    req.headers.get("x-slack-signature"),
  );
  if (!ok) return new Response("invalid signature", { status: 401 });

  const payloadStr = new URLSearchParams(raw).get("payload");
  if (!payloadStr) return new Response("ok");
  const payload = JSON.parse(payloadStr) as InteractionPayload;
  const action = payload.actions?.[0];
  if (payload.type !== "block_actions" || !action?.value) return new Response("ok");

  const decision =
    action.action_id === SLACK_ACTIONS.release
      ? "release"
      : action.action_id === SLACK_ACTIONS.decline
        ? "decline"
        : null;
  if (!decision) return new Response("ok");

  const user = await prisma.user.findUnique({ where: { slackUserId: payload.user.id } });
  if (!user) {
    await replace(payload.response_url, "I couldn't match your Slack account to Seat Board. Please answer from the dashboard.");
    return new Response("ok");
  }

  try {
    const result = await ownerRespond(action.value, user.id, decision);
    await replace(
      payload.response_url,
      decision === "release"
        ? `✅ You released *${result.seat.label}* for ${result.requester.name ?? result.requester.email}. An admin will switch it over.`
        : `👍 Got it. You're keeping *${result.seat.label}*. ${result.requester.name ?? "They"} will be told to try another seat.`,
    );
  } catch (err) {
    const msg = err instanceof RequestError ? err.message : "Something went wrong. Please use the dashboard.";
    await replace(payload.response_url, msg);
  }
  return new Response("ok");
}
