"use client";
import { useState } from "react";
import { engineColor, tokens, type UsageSeries } from "@/lib/workbench";

const dayName = (day: string, long = false) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "short" } : { weekday: "short" });

interface DotChartProps {
  days: string[];
  series: Pick<UsageSeries, "account_id" | "label" | "engine" | "days">[];
  rows?: number;
  height?: number;
  /** Show the day names and the highest value. */
  axis?: boolean;
  label: string;
  /** One colour for all, for the small total chart. */
  color?: string;
}

/**
 * Tokens per day as columns of dots, stacked by account. A second account of the same tool has hollow dots.
 * Hover or focus a day to read its numbers.
 */
export function DotChart({ days, series, rows = 8, height = 72, axis = false, label, color }: DotChartProps) {
  const [at, setAt] = useState<number | null>(null);
  const totals = days.map((_, i) => series.reduce((sum, s) => sum + (s.days[i] ?? 0), 0));
  const top = Math.max(...totals, 1);
  const best = totals.indexOf(Math.max(...totals));
  const seen = new Map<string, number>();
  const look = series.map((s) => {
    const n = seen.get(s.engine) ?? 0;
    seen.set(s.engine, n + 1);
    return { color: color ?? engineColor(s.engine), hollow: n % 2 === 1 && !color };
  });
  // Dots side by side for one day. The large chart has more, so the dots stay close together.
  const per = days.length <= 8 ? (axis ? 11 : 6) : days.length <= 31 ? 3 : 2;
  const step = 8;
  const width = days.length * per * step;
  const everyLabel = Math.ceil(days.length / 8);

  return (
    <figure className="relative m-0" onMouseLeave={() => setAt(null)}>
      <svg
        viewBox={`0 0 ${width} ${rows * step}`}
        width="100%"
        height={height}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}. Highest day: ${best >= 0 ? `${dayName(days[best] ?? "", true)}, ${tokens(totals[best] ?? 0)} tokens` : "none"}.`}
      >
        {days.map((day, d) => {
          const filled = totals[d] > 0 ? Math.max(1, Math.round((totals[d] / top) * rows)) : 0;
          const dots = [];
          for (let row = 0; row < filled; row++) {
            // Which account owns this height of the stack?
            const level = ((row + 0.5) / filled) * totals[d];
            let sum = 0;
            let owner = 0;
            for (let s = 0; s < series.length; s++) {
              sum += series[s].days[d] ?? 0;
              if (level <= sum) {
                owner = s;
                break;
              }
            }
            const one = look[owner];
            for (let c = 0; c < per; c++) {
              const x = (d * per + c + 0.5) * step;
              const y = (rows - row - 0.5) * step;
              dots.push(
                <line
                  key={`${row}-${c}`}
                  x1={x}
                  x2={x}
                  y1={y}
                  y2={y}
                  stroke={one.color}
                  strokeWidth={one.hollow ? 2.6 : 4.4}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  opacity={at === null || at === d ? 0.45 + (0.55 * (row + 1)) / filled : 0.22}
                />,
              );
            }
          }
          return (
            <g key={day} onMouseEnter={() => setAt(d)} onClick={() => setAt(d)}>
              <rect x={d * per * step} y={0} width={per * step} height={rows * step} fill="transparent" />
              {dots}
            </g>
          );
        })}
      </svg>
      {axis ? (
        <div aria-hidden className="mt-2 flex text-[12px] text-fg-3">
          {days.map((day, d) => (
            <div key={day} className="min-w-0 flex-1 text-center whitespace-nowrap">
              {(days.length - 1 - d) % everyLabel === 0 ? (
                <>
                  <div>{d === days.length - 1 ? "Today" : days.length <= 8 ? dayName(day) : `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`}</div>
                  {days.length <= 8 ? <div className={`tabular-nums ${d === best ? "text-primary" : ""}`}>{tokens(totals[d])}</div> : null}
                </>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {at !== null && days[at] ? (
        <div
          role="status"
          className="af-card pointer-events-none absolute bottom-full z-20 mb-1 px-3 py-2 text-[12px] whitespace-nowrap shadow-lg"
          style={{ left: `${((at + 0.5) / days.length) * 100}%`, transform: `translateX(${at < days.length / 4 ? "-12%" : at > (days.length * 3) / 4 ? "-88%" : "-50%"})` }}
        >
          <div className="text-fg-3">{dayName(days[at], true)}</div>
          <div className="font-semibold text-fg tabular-nums">{tokens(totals[at])} tokens</div>
          {series.length > 1
            ? series
                .filter((s) => (s.days[at] ?? 0) > 0)
                .map((s) => (
                  <div key={s.account_id} className="flex justify-between gap-4 text-fg-2 tabular-nums">
                    <span>{s.label}</span>
                    <span>{tokens(s.days[at])}</span>
                  </div>
                ))
            : null}
        </div>
      ) : null}
    </figure>
  );
}
