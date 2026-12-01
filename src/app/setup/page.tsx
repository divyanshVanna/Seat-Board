import { CircleCheck, EyeOff, LogIn, ShieldCheck, Terminal } from "lucide-react";
import { CodeBlock } from "@/components/code-block";
import { HookKeySetup } from "@/components/hook-key-setup";
import { Badge, Card, PageHeader } from "@/components/ui";
import { config } from "@/lib/config";
import { timeAgo } from "@/lib/format";
import { requireUser } from "@/lib/session";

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
    "SessionEnd": [
      { "hooks": [{ "type": "command", "command": "node \\"$HOME/.claude/seat-ping.mjs\\" end" }] }
    ]
  }
}`;

function Step({ n, title, children, done }: { n: number; title: string; children: React.ReactNode; done?: boolean }) {
  return (
    <div className="relative pl-12">
      <div
        className={
          "absolute left-0 top-0 grid size-8 place-items-center rounded-full text-sm font-semibold " +
          (done ? "bg-emerald-600 text-white" : "bg-zinc-900 text-white")
        }
      >
        {done ? <CircleCheck className="size-4" /> : n}
      </div>
      <h3 className="pt-1 font-semibold text-zinc-900">{title}</h3>
      <div className="mt-3">{children}</div>
    </div>
  );
}

export default async function SetupPage() {
  const me = await requireUser();

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Connect your laptop"
        description="A 2-minute setup so the board can show when you're using Claude Code. You keep using your own Claude account exactly as before."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0 space-y-10 p-6 sm:p-8">
          <Step n={1} title="Generate your key and install the hook script" done={Boolean(me.hookKeyHash)}>
            <HookKeySetup appUrl={config.appUrl} existingHint={me.hookKeyHint} />
          </Step>

          <Step n={2} title="Add the status line and hooks to Claude Code">
            <p className="mb-3 text-sm text-zinc-600">
              Merge this into <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[12.5px]">~/.claude/settings.json</code>{" "}
              (keep any settings you already have).
            </p>
            <CodeBlock code={HOOKS} label="~/.claude/settings.json" />
            <p className="mt-3 text-[13px] text-zinc-500">
              The status line shows your own 5-hour and weekly limits at the bottom of Claude Code (e.g.{" "}
              <code className="font-mono">5h 77% left (2h 10m) · week 59% left</code>) and shares just those numbers with the board.
              It replaces any status line you already had.
            </p>
            <p className="mt-2 text-[13px] text-zinc-500">
              Windows tip: if pings don&apos;t show up, replace <code className="font-mono">$HOME</code> with your full path, e.g.{" "}
              <code className="font-mono">C:/Users/you/.claude/seat-ping.mjs</code>.
            </p>
          </Step>

          <Step n={3} title="Test it" done={Boolean(me.lastPingAt)}>
            <CodeBlock code={`node "$HOME/.claude/seat-ping.mjs" start`} />
            <p className="mt-3 text-sm text-zinc-600">
              Last ping received:{" "}
              {me.lastPingAt ? <Badge tone="green" dot>{timeAgo(me.lastPingAt)}</Badge> : <Badge tone="zinc">not yet</Badge>}
              <span className="text-zinc-400"> · refresh this page after running the command</span>
            </p>
          </Step>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <ShieldCheck className="size-4 text-emerald-600" /> What gets sent
            </div>
            <ul className="mt-3 space-y-2 text-[13px] text-zinc-600">
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> The event: session started, prompt sent, or session ended</li>
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> Your 5-hour and weekly limit: % used and when it resets</li>
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> Your Seat Board key, so it knows it&apos;s you</li>
            </ul>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <EyeOff className="size-4 text-zinc-500" /> What never leaves your laptop
            </div>
            <ul className="mt-3 space-y-1.5 text-[13px] text-zinc-600">
              <li>• Your Claude login or tokens</li>
              <li>• Prompts, code, or file contents</li>
              <li>• Project names or paths</li>
            </ul>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <LogIn className="size-4 text-brand-600" /> Borrowed a seat?
            </div>
            <p className="mt-2 text-[13px] text-zinc-600">
              Once an admin moves the seat to you, sign in to Claude Code with <b>your own</b> account (<code className="font-mono">/login</code>). Nothing else changes.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
