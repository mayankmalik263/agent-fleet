"use client";
import { Check } from "lucide-react";
import { runStatusLabel, runSteps, type RunTone } from "@/lib/formation";
import type { AgentRead, RunRead } from "@/lib/types";

const TONE: Record<RunTone, { color: string; background: string }> = {
  neutral: { color: "var(--af-text-2)", background: "var(--af-panel-2)" },
  live: { color: "var(--af-live)", background: "var(--af-live-soft)" },
  needs: { color: "var(--af-orange)", background: "var(--af-needs-bg)" },
  done: { color: "var(--af-green)", background: "var(--af-done-soft)" },
  fail: { color: "var(--af-red)", background: "var(--af-fail-bg)" },
};

/** The run in one line: its task, where it is in its steps, and its status. */
export function RunStrip({ run, agents, waitingCount }: { run: RunRead; agents: readonly AgentRead[]; waitingCount: number }) {
  const steps = runSteps(run, agents);
  const status = runStatusLabel(run, waitingCount);
  return (
    <section aria-label="Run progress" className="af-panel flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
      <p className="min-w-0 flex-1 basis-[280px] truncate text-[14px] text-fg" title={run.task_description}>
        {run.task_description}
      </p>
      <ol aria-label="Steps" className="flex flex-wrap items-center gap-2 text-[13px]">
        {steps.map((step, i) => (
          <li key={step.label} className="flex items-center gap-2" aria-current={step.state === "current" ? "step" : undefined}>
            {i > 0 ? <span aria-hidden className="h-px w-4 bg-line" /> : null}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                step.state === "current" ? "bg-panel-2 font-medium text-fg" : step.state === "done" ? "text-fg-2" : "text-fg-3"
              }`}
            >
              {step.state === "done" ? <Check aria-hidden size={13} className="text-green" /> : null}
              {step.label}
            </span>
          </li>
        ))}
      </ol>
      <span
        role="status"
        className="inline-flex items-center rounded-full px-3 py-1 text-[13px] font-medium"
        style={TONE[status.tone]}
      >
        {status.label}
      </span>
    </section>
  );
}
