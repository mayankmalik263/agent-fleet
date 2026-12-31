import { engineColor, until, type AccountRead, type LimitWindow } from "@/lib/workbench";

/** The colour of a limit: the account's own, yellow when it is almost full, red when it is full. */
export function meterColor(engine: string, pct: number): string {
  if (pct >= 97) return "var(--af-red)";
  if (pct >= 85) return "var(--af-yellow)";
  return engineColor(engine);
}

export function Meter({ pct, engine, label, className = "" }: { pct: number; engine: string; label: string; className?: string }) {
  const value = Math.min(100, Math.max(0, pct));
  return (
    <div className={`af-meter ${className}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
      <span style={{ width: `${value}%`, minWidth: value > 0 ? 4 : 0, background: meterColor(engine, value) }} />
    </div>
  );
}

const WORDS: Record<string, string> = { "5 hours": "of 5 hours", Week: "of the week", Day: "of the day", Month: "of the month" };

/** "71% of the week        resets in 3 days" with its bar. */
export function LimitLine({ account, window: w, now }: { account: Pick<AccountRead, "engine" | "label">; window: LimitWindow; now: number }) {
  const reset = until(w.resets_at, now);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
        <span className="text-fg-3">
          <strong className="font-semibold text-fg tabular-nums">{Math.round(w.used_pct)}%</strong> {WORDS[w.label] ?? `of ${w.label.toLowerCase()}`}
        </span>
        <span className="text-fg-3">{reset ? `resets ${reset}` : w.stale ? "started again" : ""}</span>
      </div>
      <Meter pct={w.used_pct} engine={account.engine} label={`${account.label}: ${w.label}`} />
    </div>
  );
}

/** Two rings: outside the week, inside the five hours. */
export function Rings({ account, size = 26 }: { account: AccountRead; size?: number }) {
  const main = account.windows.filter((w) => w.main);
  const week = main.find((w) => w.key === "seven_day");
  const hours = main.find((w) => w.key === "five_hour");
  const ring = (radius: number, w: LimitWindow | undefined) => (
    <g key={radius}>
      <circle cx={16} cy={16} r={radius} fill="none" stroke="var(--af-panel-3)" strokeWidth={3} />
      {w && w.used_pct > 0 ? (
        <circle
          cx={16}
          cy={16}
          r={radius}
          fill="none"
          stroke={meterColor(account.engine, w.used_pct)}
          strokeWidth={3}
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${Math.min(100, w.used_pct)} 100`}
          transform="rotate(-90 16 16)"
        />
      ) : null}
    </g>
  );
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden className="shrink-0">
      {ring(13.5, week)}
      {ring(8, hours)}
    </svg>
  );
}
