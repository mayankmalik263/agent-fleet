// The run's share of the Claude plan limit, in plain words. The runner records it from Claude Code's
// rate_limit_event messages (backend: agent_fleet/runner/plan_usage.py) in run.usage_json.plan_usage.
import type { JsonObject, RunRead } from "./types";

export interface PlanWindow {
  key: string;
  /** "5-hour limit", "weekly limit", ... */
  label: string;
  /** Share of the limit that this run used, 0..1. */
  used: number;
  resetDuringRun: boolean;
}

export type PlanUsageState =
  | { kind: "measured"; windows: PlanWindow[] }
  | { kind: "measuring" }
  | { kind: "not_recorded"; reason: string };

const LABELS: Record<string, string> = {
  five_hour: "5-hour limit",
  seven_day: "weekly limit",
  seven_day_opus: "weekly Opus limit",
  seven_day_sonnet: "weekly Sonnet limit",
};
const ORDER = ["five_hour", "seven_day", "seven_day_sonnet", "seven_day_opus"];

function isObject(value: unknown): value is JsonObject {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function windowLabel(key: string): string {
  return LABELS[key] ?? `${key.replace(/_/g, " ")} limit`;
}

/** Read the plan usage of a run. Old runs and runs started inside Claude Code have none. */
export function planUsageState(run: RunRead): PlanUsageState {
  const plan = run.usage_json?.["plan_usage"];
  const raw = isObject(plan) && isObject(plan["windows"]) ? plan["windows"] : null;
  const windows: PlanWindow[] = [];
  if (raw) {
    for (const [key, value] of Object.entries(raw)) {
      if (!isObject(value)) continue;
      const used = num(value["used"]);
      if (used === null) continue;
      // Only the run's own share is shown. The account's current level and reset times are left out:
      // Claude's own Settings > Usage page is the right place for them.
      windows.push({ key, label: windowLabel(key), used: Math.max(0, used), resetDuringRun: value["reset_during_run"] === true });
    }
    windows.sort((a, b) => (ORDER.indexOf(a.key) + 1 || 99) - (ORDER.indexOf(b.key) + 1 || 99));
  }
  if (windows.length) return { kind: "measured", windows };
  if (run.source === "claude_code") return { kind: "not_recorded", reason: "Not measured for runs started inside Claude Code." };
  if (run.completed_at || ["completed", "failed", "cancelled"].includes(run.status)) {
    return { kind: "not_recorded", reason: "Not recorded for this run. Runs started after this feature show it." };
  }
  return { kind: "measuring" };
}

/** "about 3%" or "less than 1%". Claude Code reports whole percents. */
export function formatShare(share: number): string {
  const pct = Math.round(share * 100);
  return pct < 1 ? "less than 1%" : `about ${pct}%`;
}

/** One plain sentence, for example "about 3% of your 5-hour limit and less than 1% of your weekly limit". */
export function planUsageSentence(windows: PlanWindow[]): string {
  const parts = windows.slice(0, 2).map((w) => `${formatShare(w.used)} of your ${w.label}`);
  return parts.join(" and ");
}

export const PLAN_USAGE_HELP =
  "How much of your Claude plan limit this run used, as Claude shows it in Settings > Usage. " +
  "Claude Code reports whole percents, so small runs show \"less than 1%\". " +
  "Other Claude use on your account at the same time (chats, other sessions) is counted too.";
