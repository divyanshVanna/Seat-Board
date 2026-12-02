#!/usr/bin/env node
// Seat Board limit refresher.
//
// The VS Code panel never hands Claude Code's status line the 5-hour / weekly limits, so while you
// work there the board's numbers go stale. seat-ping.mjs starts this script in the background when
// the board hasn't had fresh numbers for a while (default 10 min). It runs ONE tiny headless
// Claude Code request (Haiku, no tools, no hooks, no MCP, ~1k tokens) and reads the
// `rate_limit_event` Claude Code prints, which has the same utilization claude.ai shows.
//
// It sends ONLY: 5-hour / weekly used % + reset times, the email + organization of the Claude account
// that `claude` is signed in to (from `claude auth status`, which prints no secrets), and your Seat Board key. It never reads Claude credentials/tokens; it just
// runs your own `claude` the normal way. Turn it off with "autoRefreshMinutes": 0 in
// ~/.claude/seat-board.json.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DIR = join(homedir(), ".claude");
const CACHE = join(DIR, "seat-board-usage.json");
const LOCK = join(DIR, "seat-board-refresh.lock");
const SETTINGS = join(DIR, "seat-board-refresh-settings.json");
const TIMEOUT_MS = 90_000;
const SCRIPT_VERSION = "2026.12.2";

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
  } catch {
    return null;
  }
};

function claudeAccount() {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  const files = dir ? [join(dir, ".claude.json"), join(homedir(), ".claude.json")] : [join(homedir(), ".claude.json")];
  for (const f of files) {
    const email = readJson(f)?.oauthAccount?.emailAddress;
    if (typeof email === "string" && email.includes("@")) return email.toLowerCase();
  }
  return null;
}

const ARGS = [
  "-p", "ok",
  "--model", "haiku",
  "--output-format", "stream-json", "--verbose",
  "--max-turns", "1",
  "--tools", "",
  "--system-prompt", "Reply with: ok",
  "--strict-mcp-config",
  "--settings", SETTINGS,
  "--no-session-persistence",
];

/** `claude` from PATH, then the default native install location, then via the shell (npm's claude.cmd). */
function candidates() {
  const local = join(homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return [
    { cmd: "claude", shell: false },
    ...(existsSync(local) ? [{ cmd: local, shell: false }] : []),
    { cmd: "claude", shell: true },
  ];
}

function runClaude({ cmd, shell }) {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(v);
      }
    };
    let child;
    try {
      const args = shell ? ARGS.map((a) => (/\s/.test(a) || a === "" ? `"${a}"` : a)) : ARGS;
      child = spawn(cmd, args, {
        shell,
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
        env: { ...process.env, SEAT_BOARD_REFRESH: "1" },
      });
    } catch {
      return finish(null);
    }
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, TIMEOUT_MS);
    child.on("error", () => finish(null));
    child.stdout.on("data", (d) => {
      out += d;
      for (const line of out.split("\n")) {
        if (!line.includes("rate_limit_event")) continue;
        try {
          const ev = JSON.parse(line);
          if (ev.type === "rate_limit_event" && ev.rate_limit_info) finish(ev.rate_limit_info);
        } catch {}
      }
    });
    child.on("close", () => finish(null));
  });
}

/** Which account / org this `claude` is signed in to (same binary that produced the numbers). */
function authStatus({ cmd, shell }) {
  return new Promise((resolve) => {
    let out = "";
    let child;
    try {
      child = spawn(cmd, ["auth", "status", "--json"], { shell, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => child.kill(), 20_000);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.stdout.on("data", (d) => (out += d));
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        resolve({
          email: typeof j.email === "string" ? j.email.toLowerCase() : null,
          org: j.orgId ? { id: String(j.orgId), name: j.orgName ? String(j.orgName) : undefined } : undefined,
        });
      } catch {
        resolve(null);
      }
    });
  });
}

const win = (w) =>
  w && typeof w.utilization === "number"
    ? { usedPct: Math.round(w.utilization * 1000) / 10, resetsAt: typeof w.resetsAt === "number" ? w.resetsAt : null }
    : null;

async function main() {
  if (process.env.SEAT_BOARD_REFRESH === "1") return; // never recurse
  const cfg = readJson(join(DIR, "seat-board.json"));
  if (!cfg?.url || !cfg?.key) return;

  // One refresh at a time (a stale lock from a crash expires after 3 minutes)
  const lock = readJson(LOCK);
  if (lock && Date.now() - lock.at < 3 * 60_000) return;
  writeFileSync(LOCK, JSON.stringify({ at: Date.now(), pid: process.pid }));
  // As a file, so no shell quoting can break it. No hooks → the refresh can't ping or refresh itself.
  writeFileSync(SETTINGS, JSON.stringify({ disableAllHooks: true }));

  try {
    let info = null;
    let used = null;
    for (const c of candidates()) {
      info = await runClaude(c);
      if (info) {
        used = c;
        break;
      }
    }
    const u = info?.unifiedWindows;
    if (!u) return;
    const who = await authStatus(used);
    const usage = {
      fiveHour: win(u.five_hour),
      sevenDay: win(u.seven_day),
      account: who?.email ?? claudeAccount(),
      org: who?.org,
    };
    if (!usage.fiveHour && !usage.sevenDay) return;

    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(new URL("/api/usage", cfg.url), {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
      body: JSON.stringify({ ...usage, source: "refresh", v: SCRIPT_VERSION }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
    if (res.ok) {
      const sig = JSON.stringify([
        usage.account,
        ...[usage.fiveHour?.usedPct, usage.sevenDay?.usedPct].map((v) => (v == null ? null : Math.round(v))),
      ]);
      writeFileSync(CACHE, JSON.stringify({ sig, sentAt: Date.now(), via: "refresh" }));
    }
  } finally {
    try {
      writeFileSync(LOCK, JSON.stringify({ at: 0 }));
    } catch {}
  }
}

main()
  .catch(() => {})
  .finally(() => process.exit(0));
