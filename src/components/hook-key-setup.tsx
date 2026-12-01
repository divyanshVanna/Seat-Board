"use client";

import { KeyRound, RefreshCw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { generateHookKey } from "@/app/actions";
import { ActionForm, SubmitButton } from "./action-form";
import { CodeBlock } from "./code-block";
import { cn } from "@/lib/cn";

type OS = "unix" | "windows";

export function HookKeySetup({ appUrl, existingHint }: { appUrl: string; existingHint: string | null }) {
  const [key, setKey] = useState<string | null>(null);
  const [os, setOs] = useState<OS>("windows");
  const k = key ?? "sb_YOUR_KEY";

  const install =
    os === "unix"
      ? `mkdir -p ~/.claude
curl -fsSL ${appUrl}/seat-ping.mjs -o ~/.claude/seat-ping.mjs
curl -fsSL ${appUrl}/seat-status.mjs -o ~/.claude/seat-status.mjs
cat > ~/.claude/seat-board.json <<'EOF'
{ "url": "${appUrl}", "key": "${k}" }
EOF`
      : `New-Item -ItemType Directory -Force "$HOME\\.claude" | Out-Null
Invoke-WebRequest ${appUrl}/seat-ping.mjs -OutFile "$HOME\\.claude\\seat-ping.mjs"
Invoke-WebRequest ${appUrl}/seat-status.mjs -OutFile "$HOME\\.claude\\seat-status.mjs"
'{ "url": "${appUrl}", "key": "${k}" }' | Out-File -Encoding utf8 "$HOME\\.claude\\seat-board.json"`;

  return (
    <div className="space-y-5">
      <ActionForm action={generateHookKey} onSuccess={(r) => r.data?.key && setKey(r.data.key)}>
        <div className="flex flex-col gap-4 rounded-xl bg-zinc-50 p-4 ring-1 ring-inset ring-zinc-200/70 sm:flex-row sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand-600 shadow-sm ring-1 ring-zinc-950/5">
            <KeyRound className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            {key ? (
              <>
                <div className="text-sm font-medium text-zinc-900">Your new Seat Board key</div>
                <code className="mt-1 block truncate font-mono text-[13px] text-brand-700">{key}</code>
              </>
            ) : existingHint ? (
              <>
                <div className="text-sm font-medium text-zinc-900">Key active, ends in ••••{existingHint}</div>
                <div className="text-[13px] text-zinc-500">Setting up another laptop? Generate a new one (the old one stops working).</div>
              </>
            ) : (
              <>
                <div className="text-sm font-medium text-zinc-900">Generate your personal key</div>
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
          <TriangleAlert className="size-4" /> Copy the commands below now. The key is only shown once.
        </p>
      ) : null}

      <div>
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
    </div>
  );
}
