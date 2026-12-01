#!/usr/bin/env node
// Seat Board presence ping for Claude Code hooks.
//
// Sends ONLY: the event kind (start / prompt / end) + your personal Seat Board key.
// It never reads Claude credentials, prompts, code, or paths.
// It prints nothing (UserPromptSubmit hook output would otherwise be added to Claude's context)
// and always exits 0 within ~1.5s so it can never slow down or break Claude Code.
//
// Config: ~/.claude/seat-board.json  →  { "url": "https://seatboard.yourco.com", "key": "sb_..." }

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const KINDS = { start: "SESSION_START", prompt: "PROMPT", end: "SESSION_END" };

async function main() {
  const kind = KINDS[(process.argv[2] || "").toLowerCase()];
  if (!kind) return;

  const raw = readFileSync(join(homedir(), ".claude", "seat-board.json"), "utf8").replace(/^﻿/, "");
  const { url, key } = JSON.parse(raw);
  if (!url || !key) return;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    await fetch(new URL("/api/presence", url), {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ kind }),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

main()
  .catch(() => {})
  .finally(() => process.exit(0));
