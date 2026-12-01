// The Claude usage counter: the run's share of the Claude plan limit, in plain words.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClaudeUsageCard, ClaudeUsageText } from "@/features/usage/ClaudeUsage";
import { formatShare, planUsageSentence, planUsageState } from "@/lib/planUsage";
import { makeRun } from "./fixtures";

const measured = makeRun({
  source: "dashboard",
  status: "completed",
  completed_at: "2026-12-01T16:00:00Z",
  usage_json: {
    estimated_cost_usd: 0.56,
    plan_usage: {
      samples: 12,
      windows: {
        seven_day: { start: 0.1, latest: 0.11, carried: 0, used: 0.01, resets_at: 1_900_000_000, reset_during_run: false },
        five_hour: { start: 0.4, latest: 0.43, carried: 0, used: 0.03, resets_at: 1_800_000_000, reset_during_run: false },
      },
    },
  },
});

describe("plan usage helpers", () => {
  it("reads the windows in a fixed order and words the share simply", () => {
    const state = planUsageState(measured);
    expect(state.kind).toBe("measured");
    if (state.kind !== "measured") return;
    expect(state.windows.map((w) => w.label)).toEqual(["5-hour limit", "weekly limit"]);
    expect(planUsageSentence(state.windows)).toBe("about 3% of your 5-hour limit and about 1% of your weekly limit");
    expect(formatShare(0)).toBe("less than 1%");
    expect(formatShare(0.004)).toBe("less than 1%");
    expect(formatShare(0.12)).toBe("about 12%");
  });

  it("explains runs without a measure", () => {
    expect(planUsageState(makeRun({ source: "dashboard", status: "running", completed_at: null })).kind).toBe("measuring");
    const old = planUsageState(makeRun({ source: "dashboard", status: "completed", completed_at: "2026-11-25T10:00:00Z" }));
    expect(old).toMatchObject({ kind: "not_recorded" });
    expect(planUsageState(makeRun({ source: "claude_code" }))).toMatchObject({ kind: "not_recorded" });
  });
});

describe("Claude usage display", () => {
  it("shows only the run's own share: no account level and no reset times", () => {
    render(<ClaudeUsageCard run={measured} />);
    expect(screen.getByText("Claude usage (this run)")).toBeInTheDocument();
    expect(screen.getByLabelText("This run used about 3% of your 5-hour limit and about 1% of your weekly limit")).toBeInTheDocument();
    expect(screen.queryByRole("meter")).toBeNull();
    expect(screen.queryByText(/resets|used now/)).toBeNull();
  });

  it("shows a short line and a reason when nothing was recorded", () => {
    const { rerender } = render(<ClaudeUsageText run={measured} short />);
    expect(screen.getByText(/about 3%/)).toHaveTextContent("about 3% of 5-hour limit");
    rerender(<ClaudeUsageText run={makeRun({ source: "dashboard", status: "completed", completed_at: "2026-11-25T10:00:00Z" })} short />);
    expect(screen.getByText("Not recorded")).toBeInTheDocument();
  });
});

describe("Claude account", () => {
  it("reads the plan and the email from the system status", async () => {
    const { claudeAccount } = await import("@/features/usage/ClaudeAccount");
    const { makeSystemStatus } = await import("./fixtures");
    const base = makeSystemStatus();
    const withAuth = {
      ...base,
      providers: base.providers.map((p) =>
        p.provider === "claude_code_local"
          ? { ...p, details: { ...p.details, auth: { loggedIn: true, subscriptionType: "pro", email: "me@example.com" } } }
          : p,
      ),
    };
    expect(claudeAccount(withAuth)).toEqual({ signedIn: true, plan: "Claude Pro", email: "me@example.com" });
    expect(claudeAccount(undefined)).toBeNull();
  });
});
