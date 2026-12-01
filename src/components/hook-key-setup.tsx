"use client";

import { Check, ClipboardCopy, KeyRound, RefreshCw, Sparkles, TriangleAlert, Wrench } from "lucide-react";
import { useState } from "react";
import { generateHookKey } from "@/app/actions";
import { ActionForm, SubmitButton } from "./action-form";
import { CodeBlock } from "./code-block";
import { buttonClass, cn } from "@/lib/cn";
import { setupPrompt } from "@/lib/setup-prompt";

type OS = "unix" | "windows";
type Mode = "claude" | "manual";

const HOOKS = `{
  "statusLine": {
    "type": "command",
    "command": "node \\"$HOME/.claude/seat-status.mjs\\""
  },
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "node \\"$HOME/.claude/seat-ping.mjs\\" start" }] }
    ],
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "command": "node \\"$HOME/.claude/seat-ping.mjs\\" prompt" }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "node \\"$HOME/.claude/seat-ping.mjs\\" stop" }] }
    ],
    "SessionEnd": [
      { "hooks": [{ "type": "command", "command": "node \\"$HOME/.claude/seat-ping.mjs\\" end" }] }
    ]
  }
}`;

export function HookKeySetup({ appUrl, existingHint }: { appUrl: string; existingHint: string | null }) {
  const [key, setKey] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("claude");
  const [os, setOs] = useState<OS>("windows");
  const [copied, setCopied] = useState(false);
  const k = key ?? "sb_YOUR_KEY";
  const prompt = setupPrompt(appUrl, k);

  const install =
    os === "unix"
      ? `mkdir -p ~/.claude
curl -fsSL ${appUrl}/seat-ping.mjs -o ~/.claude/seat-ping.mjs
curl -fsSL ${appUrl}/seat-status.mjs -o ~/.claude/seat-status.mjs
curl -fsSL ${appUrl}/seat-refresh.mjs -o ~/.claude/seat-refresh.mjs
cat > ~/.claude/seat-board.json <<'EOF'
{ "url": "${appUrl}", "key": "${k}" }
EOF`
      : `New-Item -ItemType Directory -Force "$HOME\\.claude" | Out-Null
Invoke-WebRequest ${appUrl}/seat-ping.mjs -OutFile "$HOME\\.claude\\seat-ping.mjs"
Invoke-WebRequest ${appUrl}/seat-status.mjs -OutFile "$HOME\\.claude\\seat-status.mjs"
Invoke-WebRequest ${appUrl}/seat-refresh.mjs -OutFile "$HOME\\.claude\\seat-refresh.mjs"
'{ "url": "${appUrl}", "key": "${k}" }' | Out-File -Encoding utf8 "$HOME\\.claude\\seat-board.json"`;

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-5">
      {/* 1. Key */}
      <ActionForm action={generateHookKey} onSuccess={(r) => r.data?.key && setKey(r.data.key)}>
        <div className="flex flex-col gap-4 rounded-xl bg-zinc-50 p-4 ring-1 ring-inset ring-zinc-200/70 sm:flex-row sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand-600 shadow-sm ring-1 ring-zinc-950/5">
            <KeyRound className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            {key ? (
              <>
                <div className="text-sm font-medium text-zinc-900">Your new Seat Board key is in the prompt below</div>
                <code className="mt-1 block truncate font-mono text-[13px] text-brand-700">{key}</code>
              </>
            ) : existingHint ? (
              <>
                <div className="text-sm font-medium text-zinc-900">Key active, ends in ••••{existingHint}</div>
                <div className="text-[13px] text-zinc-500">
                  Setting up again or on another laptop? Generate a new one (the old one stops working).
                </div>
              </>
            ) : (
              <>
                <div className="text-sm font-medium text-zinc-900">Start by generating your personal key</div>
                <div className="text-[13px] text-zinc-500">It only lets your laptop say &quot;I&apos;m active&quot;. It can&apos;t read anything.</div>
              </>
            )}
          </div>
          <SubmitButton variant={existingHint || key ? "secondary" : "primary"} icon={<RefreshCw className="size-4" />}>
            {existingHint || key ? "Regenerate" : "Generate key"}
          </SubmitButton>
        </div>
      </ActionForm>

      {key ? (
        <p className="flex items-center gap-2 text-[13px] text-amber-700">
          <TriangleAlert className="size-4 shrink-0" /> The key is only shown once. Copy the prompt (or commands) now.
        </p>
      ) : null}

      {/* 2. How */}
      <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 text-[13px] font-medium">
        {(
          [
            ["claude", "Let Claude Code do it", Sparkles],
            ["manual", "Do it by hand", Wrench],
          ] as const
        ).map(([m, label, Icon]) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 transition",
              mode === m ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800",
            )}
          >
            <Icon className="size-3.5" /> {label}
            {m === "claude" ? <span className="rounded bg-brand-100 px-1.5 text-[10px] font-semibold text-brand-700">EASY</span> : null}
          </button>
        ))}
      </div>

      {mode === "claude" ? (
        <div className="space-y-4">
          <ol className="space-y-1.5 text-sm text-zinc-700">
            <li>
              <b>1.</b> {key ? "Copy the prompt." : "Generate your key above, then copy the prompt."}
            </li>
            <li>
              <b>2.</b> Paste it into Claude Code (terminal or the VS Code panel) and let it work. It downloads and checks three small
              scripts, updates your settings without removing anything, and tests the connection.
            </li>
            <li>
              <b>3.</b> Restart Claude Code. This page shows <span className="font-medium text-emerald-700">Connected</span> once your
              first ping arrives.
            </li>
          </ol>
          <button
            type="button"
            onClick={copyPrompt}
            disabled={!key}
            className={cn(buttonClass("primary", "md"), !key && "cursor-not-allowed opacity-50")}
          >
            {copied ? <Check className="size-4" /> : <ClipboardCopy className="size-4" />}
            {copied ? "Copied! Now paste it into Claude Code" : "Copy setup prompt"}
          </button>
          <details className="group">
            <summary className="cursor-pointer text-[13px] text-zinc-500 hover:text-zinc-800">Show the prompt</summary>
            <div className="mt-3">
              <CodeBlock code={prompt} label="Prompt for Claude Code" wrap maxHeight="22rem" />
            </div>
          </details>
        </div>
      ) : (
        <div className="space-y-6">
          <div>
            <div className="mb-2 text-sm font-medium text-zinc-900">a. Install the scripts and your key</div>
            <div className="mb-2 inline-flex rounded-lg bg-zinc-100 p-0.5 text-[13px] font-medium">
              {(["windows", "unix"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setOs(o)}
                  className={cn(
                    "rounded-md px-3 py-1.5 transition",
                    os === o ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800",
                  )}
                >
                  {o === "windows" ? "Windows (PowerShell)" : "macOS / Linux"}
                </button>
              ))}
            </div>
            <CodeBlock code={install} label={os === "windows" ? "PowerShell" : "Terminal"} />
          </div>
          <div>
            <div className="mb-2 text-sm font-medium text-zinc-900">
              b. Merge this into <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[12.5px]">~/.claude/settings.json</code>{" "}
              (keep your other settings)
            </div>
            <CodeBlock code={HOOKS} label="~/.claude/settings.json" />
            <p className="mt-2 text-[13px] text-zinc-500">
              Windows: replace <code className="font-mono">$HOME</code> with your full path, e.g.{" "}
              <code className="font-mono">C:/Users/you/.claude/seat-ping.mjs</code>. The status line replaces any status line you already had.
            </p>
          </div>
          <div>
            <div className="mb-2 text-sm font-medium text-zinc-900">c. Test it</div>
            <CodeBlock code={`node "$HOME/.claude/seat-ping.mjs" start`} />
          </div>
        </div>
      )}
    </div>
  );
}
