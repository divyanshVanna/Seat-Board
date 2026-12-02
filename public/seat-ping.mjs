#!/usr/bin/env node
// Seat Board activity ping for Claude Code hooks (SessionStart / UserPromptSubmit / Stop / SessionEnd).
//
// Sends ONLY:
//   • the event (start / prompt / stop / end) and where Claude Code runs (terminal / VS Code)
//   • a one-way hash of the session id (the id itself never leaves this laptop)
//   • token COUNTS and model names for this session, counted locally from the session transcript
//     (only the numbers from each reply's "usage"; no prompt, code, file or path is read out or sent)
//   • limit-hit events Claude Code logged (which window ran out, when it resets)
//   • the EMAIL of the Claude account Claude Code is signed in to (from ~/.claude.json)
//   • your personal Seat Board key
// It never reads Claude credentials/tokens (~/.claude/.credentials.json).
// It prints nothing (UserPromptSubmit hook output would otherwise be added to Claude's context)
// and always exits 0 within ~2s so it can never slow down or break Claude Code.
//
// Limits: on any activity, if the background refresher hasn't run for a while (default 3 min), it starts
// seat-refresh.mjs in the background, so the board's 5-hour / weekly numbers stay current in the
// VS Code panel too (which never reports them itself).
// Set "autoRefreshMinutes": 0 in seat-board.json to turn that off.
//
// Config: ~/.claude/seat-board.json  →  { "url": "https://seatboard.yourco.com", "key": "sb_..." }

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const KINDS = { start: "SESSION_START", prompt: "PROMPT", stop: "STOP", end: "SESSION_END" };
const DIR = join(homedir(), ".claude");
const STATE = join(DIR, "seat-board-sessions.json");
const MAX_READ = 32 * 1024 * 1024; // per run; a huge transcript catches up over a few pings
const SCRIPT_VERSION = "2026.12.2";

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
  } catch {
    return null;
  }
};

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

/** The hook's JSON from stdin (session_id, transcript_path, …). Empty when run by hand. */
async function readHookInput() {
  if (process.stdin.isTTY) return {};
  let raw = "";
  const timer = setTimeout(() => process.stdin.destroy(), 400);
  try {
    for await (const chunk of process.stdin) raw += chunk;
  } catch {}
  clearTimeout(timer);
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

const source = () => {
  const e = process.env.CLAUDE_CODE_ENTRYPOINT || "";
  return e === "cli" ? "cli" : e.includes("vscode") ? "vscode" : "other";
};

const empty = () => ({ in: 0, out: 0, cacheRead: 0, cacheWrite: 0 });
const add = (t, u) => {
  t.in += u.input_tokens || 0;
  t.out += u.output_tokens || 0;
  t.cacheRead += u.cache_read_input_tokens || 0;
  t.cacheWrite += u.cache_creation_input_tokens || 0;
};

/**
 * Reads only the transcript lines added since the last ping and adds each reply's usage numbers
 * (once per message id: Claude Code writes one line per content block with the same usage).
 */
function countTokens(hash, transcriptPath) {
  const state = readJson(STATE) ?? {};
  const s = state[hash] ?? { offset: 0, seen: [], totals: empty(), byModel: {}, hits: [] };
  let fd;
  try {
    fd = openSync(transcriptPath, "r");
    const size = fstatSync(fd).size;
    if (size < s.offset) Object.assign(s, { offset: 0, seen: [], totals: empty(), byModel: {} }); // rewritten
    const len = Math.min(size - s.offset, MAX_READ);
    if (len > 0) {
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, s.offset);
      const text = buf.toString("utf8");
      const end = text.lastIndexOf("\n");
      if (end >= 0) {
        s.offset += Buffer.byteLength(text.slice(0, end + 1), "utf8");
        const seen = new Set(s.seen);
        for (const line of text.slice(0, end).split("\n")) {
          if (line.includes('"usage"')) {
            let o;
            try {
              o = JSON.parse(line);
            } catch {
              continue;
            }
            const m = o.message;
            if (o.type !== "assistant" || !m?.usage || !m.id || seen.has(m.id)) continue;
            seen.add(m.id);
            if (!m.model || m.model.startsWith("<")) continue;
            add(s.totals, m.usage);
            add((s.byModel[m.model] ??= empty()), m.usage);
          }
          if (line.includes('"rate_limit_info"')) {
            try {
              const info = JSON.parse(line)?.apiErrorParams?.rate_limit_info;
              const w = info?.rateLimitType;
              if (info?.status === "rejected" && (w === "five_hour" || w === "seven_day") && info.resetsAt) {
                s.hits.push({ window: w, resetsAt: info.resetsAt });
              }
            } catch {}
          }
        }
        s.seen = [...seen].slice(-300);
      }
    }
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  s.touched = Date.now();
  const hits = s.hits.splice(0); // send each hit once
  state[hash] = s;
  // forget sessions untouched for a week
  for (const [k, v] of Object.entries(state)) if (Date.now() - (v.touched ?? 0) > 7 * 86_400_000) delete state[k];
  try {
    writeFileSync(STATE, JSON.stringify(state));
  } catch {}
  return { tokens: { ...s.totals, byModel: s.byModel }, hits };
}

/** Start seat-refresh.mjs (detached) when it last ran more than autoRefreshMinutes ago. */
function maybeRefreshLimits(cfg) {
  if (process.env.SEAT_BOARD_REFRESH === "1") return;
  const minutes = cfg.autoRefreshMinutes ?? 3;
  if (!(minutes > 0)) return;
  const script = join(DIR, "seat-refresh.mjs");
  if (!existsSync(script)) return;
  const statePath = join(DIR, "seat-board-refresh.json");
  const last = Math.max(readJson(join(DIR, "seat-board-usage.json"))?.sentAt ?? 0, readJson(statePath)?.startedAt ?? 0);
  if (Date.now() - last < minutes * 60_000) return;
  writeFileSync(statePath, JSON.stringify({ startedAt: Date.now() }));
  const child = spawn(process.execPath, [script], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
}

async function main() {
  if (process.env.SEAT_BOARD_REFRESH === "1") return; // the background refresher's own Claude run
  const kind = KINDS[(process.argv[2] || "").toLowerCase()];
  if (!kind) return;

  const cfg = readJson(join(DIR, "seat-board.json"));
  if (!cfg?.url || !cfg?.key) return;
  try {
    maybeRefreshLimits(cfg);
  } catch {}

  const input = await readHookInput();
  const body = { kind, account: claudeAccount(), v: SCRIPT_VERSION };
  if (typeof input.session_id === "string" && input.session_id) {
    const hash = createHash("sha256").update(input.session_id).digest("hex").slice(0, 32);
    body.session = { id: hash, source: source() };
    if (typeof input.transcript_path === "string" && input.transcript_path) {
      const counted = countTokens(hash, input.transcript_path);
      if (counted) {
        body.tokens = counted.tokens;
        if (counted.hits.length) body.limitHits = counted.hits;
      }
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    await fetch(new URL("/api/presence", cfg.url), {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

main()
  .catch(() => {})
  .finally(() => process.exit(0));
