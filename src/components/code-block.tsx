"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";

export function CodeBlock({
  code,
  label,
  wrap,
  maxHeight,
  copyLabel = "Copy",
}: {
  code: string;
  label?: string;
  /** Wrap long lines (for prose like prompts) instead of scrolling sideways */
  wrap?: boolean;
  /** Scroll vertically past this height, e.g. "18rem" */
  maxHeight?: string;
  copyLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl bg-zinc-950 ring-1 ring-zinc-950/10">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2">
        <span className="text-xs font-medium text-zinc-400">{label ?? "Terminal"}</span>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-white"
        >
          {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : copyLabel}
        </button>
      </div>
      <pre
        className={cn(
          "px-4 py-3.5 font-mono text-[12.5px] leading-relaxed text-zinc-100",
          wrap ? "whitespace-pre-wrap break-words" : "overflow-x-auto",
          maxHeight && "overflow-y-auto",
        )}
        style={maxHeight ? { maxHeight } : undefined}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
