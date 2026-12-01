"use client";

import { useMemo, useRef, useState } from "react";
import { SERIES } from "./charts";

type Point = { t: number; five: number | null; week: number | null };

const W = 720;
const H = 200;
const PAD = { l: 34, r: 12, t: 12, b: 26 };

/**
 * 5-hour and weekly "% used" over the last 7 days. One y-axis (0–100 %), 2px lines,
 * crosshair + tooltip on hover, legend with the latest values (identity never by color alone).
 */
export function LimitChart({ points, timezone, from, to }: { points: Point[]; timezone: string; from: number; to: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  const x = (t: number) => PAD.l + ((t - from) / Math.max(1, to - from)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - Math.min(100, v) / 100) * (H - PAD.t - PAD.b);

  const path = (key: "five" | "week") => {
    // Break the line across gaps > 3h (nights, days off) instead of drawing a slope through time with no readings
    let d = "";
    let pen = false;
    let prevT = -Infinity;
    for (const p of points) {
      const v = p[key];
      if (v === null) {
        pen = false;
        continue;
      }
      if (p.t - prevT > 3 * 3_600_000) pen = false;
      d += `${pen ? "L" : "M"}${x(p.t).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
      prevT = p.t;
    }
    return d;
  };

  const ticks = useMemo(() => {
    const out: { t: number; label: string }[] = [];
    const fmt = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, weekday: "short", day: "numeric" });
    for (let t = to; t >= from; t -= 86_400_000) out.push({ t, label: fmt.format(t) });
    return out.reverse();
  }, [from, to, timezone]);

  const fmtTime = (t: number) =>
    new Intl.DateTimeFormat("en-IN", { timeZone: timezone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(t);

  const last = points.length ? points[points.length - 1] : null;
  const hp = hover !== null ? points[hover] : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!ref.current || !points.length) return;
    const rect = ref.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestD = Infinity;
    points.forEach((p, i) => {
      const d = Math.abs(x(p.t) - px);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(best);
  };

  if (!points.length) {
    return <div className="grid h-[200px] place-items-center rounded-xl bg-zinc-50 text-sm text-zinc-400">No limit readings in the last 7 days yet</div>;
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        {(
          [
            ["5-hour window", "five", SERIES[0]],
            ["Weekly", "week", SERIES[1]],
          ] as const
        ).map(([label, key, color]) => (
          <div key={key} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ background: color }} />
            <span className="text-zinc-600">{label}</span>
            {last?.[key] !== null && last?.[key] !== undefined ? (
              <span className="font-medium tabular-nums text-zinc-900">{Math.round(last[key]!)}% used now</span>
            ) : null}
          </div>
        ))}
      </div>
      <div className="relative">
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-none select-none"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label="5-hour and weekly limit used over the last 7 days"
        >
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="#f4f4f5" strokeWidth={1} />
              <text x={PAD.l - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill="#a1a1aa">
                {v}%
              </text>
            </g>
          ))}
          {ticks.map((tk) => (
            <text key={tk.t} x={x(tk.t)} y={H - 8} textAnchor="middle" fontSize={10} fill="#a1a1aa">
              {tk.label}
            </text>
          ))}
          <path d={path("week")} fill="none" stroke={SERIES[1]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <path d={path("five")} fill="none" stroke={SERIES[0]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {last ? (
            <>
              {last.week !== null ? <circle cx={x(last.t)} cy={y(last.week)} r={4} fill={SERIES[1]} stroke="#fff" strokeWidth={2} /> : null}
              {last.five !== null ? <circle cx={x(last.t)} cy={y(last.five)} r={4} fill={SERIES[0]} stroke="#fff" strokeWidth={2} /> : null}
            </>
          ) : null}
          {hp ? (
            <g>
              <line x1={x(hp.t)} x2={x(hp.t)} y1={PAD.t} y2={H - PAD.b} stroke="#71717a" strokeWidth={1} strokeDasharray="3 3" />
              {hp.week !== null ? <circle cx={x(hp.t)} cy={y(hp.week)} r={4.5} fill={SERIES[1]} stroke="#fff" strokeWidth={2} /> : null}
              {hp.five !== null ? <circle cx={x(hp.t)} cy={y(hp.five)} r={4.5} fill={SERIES[0]} stroke="#fff" strokeWidth={2} /> : null}
            </g>
          ) : null}
        </svg>
        {hp ? (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px] text-white shadow-lg"
            style={{ left: `${(x(hp.t) / W) * 100}%` }}
          >
            <div className="font-medium">{fmtTime(hp.t)}</div>
            {hp.five !== null ? <div>5-hour: {Math.round(hp.five)}% used</div> : null}
            {hp.week !== null ? <div>Weekly: {Math.round(hp.week)}% used</div> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
