#!/usr/bin/env node
// Seat Board status line for Claude Code.
//
// Claude Code pipes a JSON blob to this script on every status line refresh. We:
//   1. print a one-line status:  Opus 5.5 · 5h 23% used (resets 2h 10m) · week 41% used
//      ("used" like claude.ai Settings → Usage; colour turns yellow/red as it fills up)
//   2. share ONLY rate_limits.five_hour / seven_day (used % + reset time) with Seat Board,
//      plus the EMAIL of the Claude account they belong to (read from ~/.claude.json, so the
//      numbers land on that account owner's card) and its Claude org — only when the numbers change.
//      (An idle terminal keeps showing its last numbers; repeating them would overwrite fresher ones.)
// Nothing else from the JSON (paths, session ids, prompts, costs) leaves this machine,
// and no Claude credentials/tokens (~/.claude/.credentials.json) are read.
//
// Config: ~/.claude/seat-board.json  →  { "url": "https://seatboard.yourco.com", "key": "sb_..." }

import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DIR = join(homedir(), ".claude");
const SENT = join(DIR, "seat-board-status.json"); // what this status line last sent (dedupe only)
const SCRIPT_VERSION = "2026.12.2";

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
  } catch {
    return null;
  }
};

/** Org of the signed-in Claude account, from ~/.claude.json (metadata only). */
function claudeOrg() {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  const files = dir ? [join(dir, ".claude.json"), join(homedir(), ".claude.json")] : [join(homedir(), ".claude.json")];
  for (const f of files) {
    const a = readJson(f)?.oauthAccount;
    if (a?.organizationUuid) return { id: String(a.organizationUuid), name: a.organizationName ? String(a.organizationName) : undefined };
  }
  return undefined;
}

/** Email of the signed-in Claude account (account metadata only, never a token). */
function claudeAccount() {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  const files = dir ? [join(dir, ".claude.json"), join(homedir(), ".claude.json")] : [join(homedir(), ".claude.json")];
  for (const f of files) {
    const email = readJson(f)?.oauthAccount?.emailAddress;
    if (typeof email === "string" && email.includes("@")) return email.toLowerCase();
  }
  return null;
}

async function readStdin() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  try {
    return JSON.parse(input);
  } catch {
    return {};
  }
}

const win = (w) =>
  w && typeof w.used_percentage === "number"
    ? { usedPct: w.used_percentage, resetsAt: typeof w.resets_at === "number" ? w.resets_at : null }
    : null;

const color = (left, text) => {
  const c = left > 50 ? 32 : left > 20 ? 33 : 31; // green / yellow / red
  return `\x1b[${c}m${text}\x1b[0m`;
};

const until = (epochSec) => {
  if (!epochSec) return "";
  const mins = Math.max(0, Math.round((epochSec * 1000 - Date.now()) / 60_000));
  if (mins < 60) return ` (resets ${mins}m)`;
  if (mins < 1440) return ` (resets ${Math.floor(mins / 60)}h ${mins % 60}m)`;
  return ` (resets ${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h)`;
};

async function send(usage) {
  const cfg = readJson(join(DIR, "seat-board.json"));
  if (!cfg?.url || !cfg?.key) return;

  // A different account (after /login) always resends, so its numbers move to the right card at once.
  const sig = JSON.stringify([
    usage.account,
    ...[usage.fiveHour?.usedPct, usage.sevenDay?.usedPct].map((v) => (v == null ? null : Math.round(v))),
  ]);
  if (readJson(SENT)?.sig === sig) return; // unchanged → nothing new to tell the board

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1000);
  try {
    const res = await fetch(new URL("/api/usage", cfg.url), {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
      body: JSON.stringify({ ...usage, org: claudeOrg(), source: "statusline", v: SCRIPT_VERSION }),
      signal: ctrl.signal,
    });
    if (res.ok) writeFileSync(SENT, JSON.stringify({ sig, sentAt: Date.now() }));
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const data = await readStdin();
  const rl = data.rate_limits ?? {};
  const usage = { fiveHour: win(rl.five_hour), sevenDay: win(rl.seven_day), account: claudeAccount() };

  const parts = [];
  if (data.model?.display_name) parts.push(data.model.display_name);
  if (usage.fiveHour) {
    const used = Math.min(100, Math.max(0, Math.round(usage.fiveHour.usedPct)));
    parts.push(color(100 - used, `5h ${used}% used`) + until(usage.fiveHour.resetsAt));
  }
  if (usage.sevenDay) {
    const used = Math.min(100, Math.max(0, Math.round(usage.sevenDay.usedPct)));
    parts.push(color(100 - used, `week ${used}% used`) + until(usage.sevenDay.resetsAt));
  }
  if (!usage.fiveHour && !usage.sevenDay) parts.push("limits: waiting for first reply");
  console.log(parts.join(" · "));

  if (usage.fiveHour || usage.sevenDay) await send(usage).catch(() => {});
}

main()
  .catch(() => console.log("Seat Board"))
  .finally(() => process.exit(0));
