import { createHmac, timingSafeEqual } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "./db";

const token = () => process.env.SLACK_BOT_TOKEN || "";
export const slackEnabled = () => Boolean(token());

type SlackResponse = { ok: boolean; error?: string; user?: { id: string } };

async function slack(method: string, body: Record<string, unknown>, form = false): Promise<SlackResponse | null> {
  if (!slackEnabled()) return null;
  try {
    const res = await fetch(`https://slack.com/api/${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token()}`,
        "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json; charset=utf-8",
      },
      body: form
        ? new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]))
        : JSON.stringify(body),
    });
    const json = (await res.json()) as SlackResponse;
    if (!json.ok) console.warn(`[slack] ${method} failed: ${json.error}`);
    return json;
  } catch (err) {
    console.warn(`[slack] ${method} error`, err);
    return null;
  }
}

async function slackIdFor(user: Pick<User, "id" | "email" | "slackUserId">) {
  if (user.slackUserId) return user.slackUserId;
  const res = await slack("users.lookupByEmail", { email: user.email }, true);
  const id = res?.ok ? res.user?.id : undefined;
  if (id) await prisma.user.update({ where: { id: user.id }, data: { slackUserId: id } }).catch(() => {});
  return id;
}

export async function dmUser(
  user: Pick<User, "id" | "email" | "slackUserId">,
  text: string,
  blocks?: unknown[],
) {
  const channel = await slackIdFor(user);
  if (!channel) return;
  await slack("chat.postMessage", { channel, text, ...(blocks ? { blocks } : {}) });
}

export async function notifyAdmins(text: string) {
  const channel = process.env.SLACK_ADMIN_CHANNEL_ID;
  if (!channel) return;
  await slack("chat.postMessage", { channel, text });
}

export const SLACK_ACTIONS = { release: "seat_release", decline: "seat_decline" } as const;

export function ownerPromptBlocks(opts: { requestId: string; requester: string; seat: string; note: string | null; url: string }) {
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          `*${opts.requester}* would like to borrow *${opts.seat}* for a while.` +
          (opts.note ? `\n> ${opts.note.replace(/\n/g, "\n> ")}` : "") +
          `\nIf you're not using Claude right now, release it. An admin will move it over and give it back when they're done.`,
      },
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          style: "primary",
          text: { type: "plain_text", text: "Release my seat" },
          action_id: SLACK_ACTIONS.release,
          value: opts.requestId,
        },
        {
          type: "button",
          text: { type: "plain_text", text: "I need it now" },
          action_id: SLACK_ACTIONS.decline,
          value: opts.requestId,
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Open Seat Board" },
          url: opts.url,
        },
      ],
    },
  ];
}

/** Verifies an incoming Slack request (https://api.slack.com/authentication/verifying-requests-from-slack). */
export function verifySlackSignature(rawBody: string, timestamp: string | null, signature: string | null) {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret || !timestamp || !signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 60 * 5) return false;
  const expected = "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
