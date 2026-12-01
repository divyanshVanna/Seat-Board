import { cn } from "@/lib/cn";

/**
 * Small, dependency-free charts (server-rendered; hover tooltips are CSS-only).
 * Colors: validated categorical slots (blue, orange, aqua) and a one-hue blue sequential ramp.
 * Because two slots sit below 3:1 on white, every chart ships visible value labels or a table view.
 */

export const SERIES = ["#257de0", "#f47230", "#00b894"] as const;
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
const ZERO = "#f4f4f5";

function Tip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white shadow-lg group-hover:block",
        className,
      )}
    >
      {children}
    </div>
  );
}

// ── Vertical bars (one series over days) ──────────────────────
export function DayBars({
  data,
  format = (v) => String(v),
  unit,
  height = 140,
  color = SERIES[0],
}: {
  data: { label: string; value: number }[];
  format?: (v: number) => string;
  unit: string;
  height?: number;
  color?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const every = data.length > 20 ? 7 : data.length > 10 ? 2 : 1;
  return (
    <div>
      <div className="relative flex items-end gap-[2px] border-b border-zinc-200" style={{ height }}>
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-zinc-100" />
        <span className="absolute -top-0.5 right-0 -translate-y-full text-[10px] text-zinc-400">{format(max)}</span>
        {data.map((d, i) => (
          <div key={i} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t-[4px] transition-opacity group-hover:opacity-80"
              style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value > 0 ? 2 : 0, background: color }}
            />
            <div className="absolute inset-0" />
            <Tip>
              {d.label}: {format(d.value)} {unit}
            </Tip>
          </div>
        ))}
      </div>
      {/* Labels sit at their bar's centre and may overflow it; the last day is shown unless it would collide */}
      <div className="relative mt-1.5 h-3.5 text-[10px] text-zinc-400">
        {data.map((d, i) => {
          const show = i % every === 0 || (i === data.length - 1 && (data.length - 1) % every >= Math.ceil(every / 2));
          if (!show) return null;
          return (
            <span
              key={i}
              className="absolute -translate-x-1/2 whitespace-nowrap"
              style={{ left: `${((i + 0.5) / data.length) * 100}%` }}
            >
              {d.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

// ── Weekday × hour heatmap ────────────────────────────────────
export function Heatmap({ grid, days, hourLabel, unit = "prompts" }: { grid: number[][]; days: readonly string[]; hourLabel: (h: number) => string; unit?: string }) {
  const values = grid.flat().filter((v) => v > 0).sort((a, b) => a - b);
  const step = (v: number) => {
    if (v <= 0 || !values.length) return ZERO;
    const rank = values.findIndex((x) => x >= v) / Math.max(1, values.length - 1);
    return RAMP[Math.min(RAMP.length - 1, Math.floor(rank * RAMP.length))];
  };
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[560px]">
        <div className="grid gap-[2px]" style={{ gridTemplateColumns: "36px repeat(24, minmax(0, 1fr))" }}>
          <div />
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="text-center text-[10px] text-zinc-400">
              {h % 3 === 0 ? hourLabel(h).replace(" ", "") : ""}
            </div>
          ))}
          {grid.map((row, d) => (
            <Row key={d} label={days[d]} row={row} color={step} hourLabel={hourLabel} unit={unit} />
          ))}
        </div>
        <div className="mt-3 flex items-center justify-end gap-1.5 text-[10px] text-zinc-400">
          Fewer
          {[ZERO, ...RAMP].map((c) => (
            <span key={c} className="size-2.5 rounded-[3px]" style={{ background: c }} />
          ))}
          More {unit}
        </div>
      </div>
    </div>
  );
}

function Row({ label, row, color, hourLabel, unit }: { label: string; row: number[]; color: (v: number) => string; hourLabel: (h: number) => string; unit: string }) {
  return (
    <>
      <div className="flex items-center text-[11px] font-medium text-zinc-500">{label}</div>
      {row.map((v, h) => (
        <div key={h} className="group relative aspect-square rounded-[4px]" style={{ background: color(v) }}>
          <Tip>
            {label} {hourLabel(h)}–{hourLabel((h + 1) % 24)}: {v} {unit}
          </Tip>
        </div>
      ))}
    </>
  );
}

// ── Share of a whole (horizontal, segments with 2px gaps) ─────
export function ShareBar({ parts, format = (v) => String(v) }: { parts: { label: string; value: number }[]; format?: (v: number) => string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return <div className="text-sm text-zinc-400">No data yet</div>;
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full">
        {shown.map((p) => (
          <div
            key={p.label}
            className="group relative h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(p.value / total) * 100}%`, background: SERIES[parts.indexOf(p) % SERIES.length] }}
          >
            <Tip>
              {p.label}: {Math.round((p.value / total) * 100)}%
            </Tip>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {parts.map((p, i) => (
          <div key={p.label} className="flex items-center gap-1.5 text-[13px]">
            <span className="size-2.5 rounded-full" style={{ background: SERIES[i % SERIES.length] }} />
            <span className="text-zinc-600">{p.label}</span>
            <span className="font-medium tabular-nums text-zinc-900">{Math.round((p.value / total) * 100)}%</span>
            <span className="text-xs text-zinc-400">({format(p.value)})</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Tiny trend for tables ─────────────────────────────────────
export function Spark({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-6 w-24 items-end gap-px" role="img" aria-label={`${label}: ${values.join(", ")}`}>
      {values.map((v, i) => (
        <div
          key={i}
          className="flex-1 rounded-t-[2px]"
          style={{ height: `${Math.max(v > 0 ? 12 : 4, (v / max) * 100)}%`, background: v > 0 ? SERIES[0] : ZERO }}
        />
      ))}
    </div>
  );
}
