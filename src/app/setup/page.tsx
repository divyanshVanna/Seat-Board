import { CircleCheck, CircleDashed, EyeOff, Gauge, LogIn, ShieldCheck, Terminal, TriangleAlert } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { HookKeySetup } from "@/components/hook-key-setup";
import { Card, PageHeader } from "@/components/ui";
import { LATEST_SCRIPTS, onOtherAccount, onOtherOrg, scriptsOutdated, teamOrg } from "@/lib/claude-account";
import { CodeBlock } from "@/components/code-block";
import { prisma } from "@/lib/db";
import { updatePrompt } from "@/lib/setup-prompt";
import { config } from "@/lib/config";
import { timeAgo } from "@/lib/format";
import { requireUser } from "@/lib/session";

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

function Check({ ok, warn, label, detail }: { ok: boolean; warn?: boolean; label: string; detail: React.ReactNode }) {
  const Icon = warn ? TriangleAlert : ok ? CircleCheck : CircleDashed;
  return (
    <li className="flex gap-3 py-2.5">
      <Icon className={"mt-0.5 size-4 shrink-0 " + (warn ? "text-amber-600" : ok ? "text-emerald-600" : "text-zinc-300")} />
      <div className="min-w-0">
        <div className="text-sm font-medium text-zinc-900">{label}</div>
        <div className="text-[13px] text-zinc-500">{detail}</div>
      </div>
    </li>
  );
}

export default async function SetupPage() {
  const me = await requireUser();
  const now = new Date();
  const connected = Boolean(me.lastPingAt);
  const other = onOtherAccount(me);
  const team = teamOrg(await prisma.user.findMany({ select: { claudeOrgId: true, claudeOrgName: true } }));
  const wrongOrg = onOtherOrg(me, team);
  const outdated = scriptsOutdated(me);

  return (
    <div className="animate-fade-up">
      <AutoRefresh seconds={10} />
      <PageHeader
        title="Connect your laptop"
        description="Copy one prompt into Claude Code and it sets everything up and tests it for you. You keep using your own Claude account exactly as before."
      />

      {me.hookKeyHash ? (
        <Card className={"mb-6 p-5 sm:p-6 " + (outdated ? "ring-2 ring-brand-500/40" : "")}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-zinc-900">Already connected? Update to the latest scripts</h3>
            {outdated ? (
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">Your laptop has {me.scriptVersion ?? "an older version"}</span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">You&apos;re on {LATEST_SCRIPTS}</span>
            )}
          </div>
          <p className="mt-1 mb-4 text-sm text-zinc-600">
            Copy this into Claude Code. It replaces the three scripts, adds any missing hooks, keeps your key, and tests everything. No new key needed.
          </p>
          <CodeBlock code={updatePrompt(config.appUrl, LATEST_SCRIPTS)} label="Update prompt for Claude Code" copyLabel="Copy update prompt" wrap maxHeight="14rem" />
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0 space-y-10 p-6 sm:p-8">
          <Step n={1} title="Connect Claude Code" done={Boolean(me.hookKeyHash) && connected}>
            <HookKeySetup appUrl={config.appUrl} existingHint={me.hookKeyHint} />
          </Step>

          <Step n={2} title="Check it's working" done={connected && !other}>
            <ul className="divide-y divide-zinc-100 rounded-xl px-4 ring-1 ring-inset ring-zinc-200/70">
              <Check
                ok={connected}
                label={connected ? "Connected" : "Waiting for the first ping"}
                detail={
                  connected
                    ? `Last activity ${timeAgo(me.lastPingAt, now)}. This page updates by itself.`
                    : "Run the prompt (or the commands), then send any message in Claude Code."
                }
              />
              <Check
                ok={Boolean(me.claudeAccountEmail) && !other}
                warn={other}
                label="Claude account"
                detail={
                  me.claudeAccountEmail ? (
                    other ? (
                      <>
                        Claude Code is signed in as <b>{me.claudeAccountEmail}</b>, not your own account. Its activity and limits go to that
                        account&apos;s owner. Use <code className="font-mono">/login</code> to switch back.
                      </>
                    ) : (
                      <>Signed in as {me.claudeAccountEmail}</>
                    )
                  ) : (
                    "Shows up after the first ping from the latest scripts."
                  )
                }
              />
              <Check
                ok={Boolean(me.claudeOrgId) && !wrongOrg}
                warn={wrongOrg}
                label="Claude organization"
                detail={
                  me.claudeOrgId
                    ? wrongOrg
                      ? `Limits come from "${me.claudeOrgName ?? me.claudeOrgId}", not the team's "${team?.name}". They won't show until Claude Code is signed in to the team org (check /status).`
                      : `${me.claudeOrgName ?? me.claudeOrgId}`
                    : "Shows up after the first limit report from the latest scripts."
                }
              />
              <Check
                ok={!outdated}
                warn={outdated}
                label="Scripts"
                detail={outdated ? `Your laptop runs ${me.scriptVersion ?? "an older version"}; latest is ${LATEST_SCRIPTS}. Use the update prompt above.` : `Up to date (${LATEST_SCRIPTS})`}
              />
              <Check
                ok={Boolean(me.usageReportedAt)}
                label="5-hour and weekly limits"
                detail={
                  me.usageReportedAt ? (
                    `Last reported ${timeAgo(me.usageReportedAt, now)}.`
                  ) : (
                    <>
                      Send a message in Claude Code; they arrive within a few minutes.
                    </>
                  )
                }
              />
            </ul>
          </Step>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <ShieldCheck className="size-4 text-emerald-600" /> What gets sent
            </div>
            <ul className="mt-3 space-y-2 text-[13px] text-zinc-600">
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> The event (session started, prompt sent, reply finished, session ended) and whether it&apos;s the terminal or VS Code</li>
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> Token counts and model names per session, counted on your laptop (numbers only), plus a scrambled session id</li>
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> Your 5-hour and weekly limit: % used and when it resets</li>
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> The email of the Claude account Claude Code is signed in to, so activity and limits land on that account owner&apos;s card</li>
              <li className="flex gap-2"><Terminal className="mt-0.5 size-3.5 shrink-0 text-zinc-400" /> Your Seat Board key, so it knows which laptop sent it</li>
            </ul>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <EyeOff className="size-4 text-zinc-500" /> What never leaves your laptop
            </div>
            <ul className="mt-3 space-y-1.5 text-[13px] text-zinc-600">
              <li>• Your Claude login or tokens</li>
              <li>• Prompts, replies, code, or file contents (the transcript is only read for token numbers)</li>
              <li>• Project names or paths</li>
            </ul>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <Gauge className="size-4 text-brand-600" /> Where limits come from
            </div>
            <ul className="mt-3 space-y-1.5 text-[13px] text-zinc-600">
              <li>• In a terminal, <code className="font-mono">claude</code> reports them after every reply.</li>
              <li>• In the VS Code panel (or when a terminal sits idle), a tiny background Haiku request refreshes them every few minutes while you work. Turn it off with <code className="font-mono">&quot;autoRefreshMinutes&quot;: 0</code> in <code className="font-mono">~/.claude/seat-board.json</code>.</li>
              <li>• Keep Claude Code current: <code className="font-mono">claude update</code>.</li>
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
