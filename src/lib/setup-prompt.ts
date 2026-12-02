/**
 * The "set it up for me" prompt people paste into their own Claude Code.
 * Claude downloads + reviews the two scripts, merges settings.json without losing anything,
 * and tests the connection against GET /api/presence.
 */
export function setupPrompt(appUrl: string, key: string) {
  return `Set up Seat Board on this computer. Seat Board is our team's internal dashboard that shows who is active in Claude Code and how much of their 5-hour / weekly limit is left. Do every step yourself, test it, then report back.

Seat Board URL: ${appUrl}
My Seat Board key: ${key}

In the steps below, HOME means my home directory as a full absolute path with forward slashes (for example C:/Users/me or /Users/me). Never write $HOME or ~ into files.

1. Download ${appUrl}/seat-ping.mjs, ${appUrl}/seat-status.mjs and ${appUrl}/seat-refresh.mjs into HOME/.claude/ (create the folder if needed). Read all three before keeping them and tell me in one line what they do. They should only send, and only to ${appUrl}: an event name, whether Claude Code runs in a terminal or VS Code, a one-way hash of the session id, token counts and model names counted locally from the session transcript (numbers only, no prompt or code text), limit-hit events, the email of my signed-in Claude account, my 5-hour/weekly usage percentages with reset times, and my key. seat-refresh.mjs may also run one tiny "claude -p" request (Haiku, no tools, no hooks) and "claude auth status" to read my current limits and which organization they belong to, at most every few minutes while I use Claude Code; that is expected. If they do anything else, stop and tell me.

2. Write HOME/.claude/seat-board.json with exactly this content (UTF-8, no BOM):
{ "url": "${appUrl}", "key": "${key}" }

3. Update HOME/.claude/settings.json without losing anything already in it:
   - If it exists, first copy it to HOME/.claude/settings.json.pre-seatboard.bak.
   - Set "statusLine" to { "type": "command", "command": "node \\"HOME/.claude/seat-status.mjs\\"" }. If a different statusLine is already set, show it to me and ask before replacing it.
   - Under "hooks", add one entry each to SessionStart, UserPromptSubmit, Stop and SessionEnd that runs: node "HOME/.claude/seat-ping.mjs" start (SessionStart), ... prompt (UserPromptSubmit), ... stop (Stop), ... end (SessionEnd). Entry format: { "hooks": [{ "type": "command", "command": "<the command>" }] }. Keep every existing hook, and don't add a second seat-ping entry if one is already there.
   - Check the file is still valid JSON.

4. Test it:
   a. Run node "HOME/.claude/seat-ping.mjs" start. It prints nothing and exits with code 0.
   b. Send GET ${appUrl}/api/presence with the header "Authorization: Bearer ${key}". The JSON must have "ok": true and a "lastPingAt" from the last minute. "claudeAccount" should be my own Claude email; if "onOtherAccount" is true, warn me that Claude Code is signed in to someone else's account.
   c. Pipe the text {} into node "HOME/.claude/seat-status.mjs". It should print a line ending in "limits: waiting for first reply".
   d. Run claude --version. If it is older than the latest release, tell me to run: claude update (older versions don't share limits).
   e. Run node "HOME/.claude/seat-refresh.mjs" (takes about 5-10 seconds), then repeat step b: "limitsReportedAt" should now be from the last minute, and tell me "claudeOrg". Also run claude auth status; if its organization is not my team's Claude Team org, warn me that Seat Board won't show limits from another org.

5. Finish with a short report: which files you created or changed, each test result, and a reminder to restart Claude Code. Also tell me: while I work (terminal or VS Code panel), the board's limits refresh by themselves every few minutes using one tiny Haiku request; I can turn that off by adding "autoRefreshMinutes": 0 to HOME/.claude/seat-board.json.

Never read, copy or send ~/.claude/.credentials.json or any Claude login token.`;
}

/** For people who are already connected: refresh the scripts and hooks, keep the existing key. */
export function updatePrompt(appUrl: string, version: string) {
  return `Update my Seat Board setup on this computer to the latest version (${version}). Keep my existing Seat Board key. Do every step yourself, test it, then report back.

Seat Board URL: ${appUrl}
In the steps below, HOME means my home directory as a full absolute path with forward slashes (for example C:/Users/me or /Users/me). Never write $HOME or ~ into files.

1. Download ${appUrl}/seat-ping.mjs, ${appUrl}/seat-status.mjs and ${appUrl}/seat-refresh.mjs into HOME/.claude/, replacing the old copies. Read all three first and tell me in one line what they do. They should only send, and only to ${appUrl}: an event name, terminal vs VS Code, a one-way hash of the session id, token counts and model names counted locally (numbers only), limit-hit events, my Claude account email and organization, my 5-hour/weekly usage percentages with reset times, and my key. seat-refresh.mjs runs one tiny "claude -p" request (Haiku, no tools, no hooks) and "claude auth status" to read my current limits and which org they belong to; that is expected. If they do anything else, stop and tell me.

2. Do not change HOME/.claude/seat-board.json (it holds my key). If it doesn't exist, stop and tell me to use the setup prompt on the Seat Board Setup page instead.

3. Update HOME/.claude/settings.json without losing anything in it. First copy it to HOME/.claude/settings.json.pre-seatboard-update.bak. Then make sure:
   - "statusLine" is { "type": "command", "command": "node \\"HOME/.claude/seat-status.mjs\\"" }. If a different statusLine is set, show it to me and ask before replacing it.
   - "hooks" has one entry each in SessionStart, UserPromptSubmit, Stop and SessionEnd running node "HOME/.claude/seat-ping.mjs" with start, prompt, stop and end. Entry format: { "hooks": [{ "type": "command", "command": "<the command>" }] }. Add only what is missing; never add a second seat-ping entry; keep every other hook.
   - The file is still valid JSON.

4. Test it:
   a. Run node "HOME/.claude/seat-refresh.mjs" (about 5-10 seconds).
   b. Read the key from HOME/.claude/seat-board.json and send GET ${appUrl}/api/presence with the header "Authorization: Bearer <that key>". Check: "ok" is true, "scriptVersion" is "${version}", "limitsReportedAt" is from the last minute, and tell me "claudeOrg".
   c. Run claude auth status and tell me the email and organization. If the organization is not my team's Claude Team org, warn me clearly: Seat Board won't show limits from another org.
   d. Run claude --version. If it is older than the latest release, tell me to run: claude update.

5. Finish with a short report (files changed, test results) and remind me to restart Claude Code. Never read, copy or send ~/.claude/.credentials.json or any Claude login token.`;
}
