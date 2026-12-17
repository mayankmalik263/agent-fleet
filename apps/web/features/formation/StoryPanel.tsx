"use client";
import { useMemo } from "react";
import { runStory, type StoryTone } from "@/lib/formation";
import type { AgentRead, EventRead, RunRead } from "@/lib/types";

const TONE_COLOR: Record<StoryTone, string> = {
  plan: "var(--af-text-3)",
  live: "var(--af-live)",
  needs: "var(--af-orange)",
  done: "var(--af-green)",
  fail: "var(--af-red)",
};

/** Simple view: what is happening, in plain sentences. */
export function StoryPanel({ run, agents, events, waitingCount, className = "" }: { run: RunRead; agents: readonly AgentRead[]; events: readonly EventRead[]; waitingCount: number; className?: string }) {
  const lines = useMemo(() => runStory(run, agents, events, waitingCount), [run, agents, events, waitingCount]);
  return (
    <section aria-labelledby="story-title" className={`af-panel flex flex-col ${className}`}>
      <h2 id="story-title" className="border-b border-line-soft px-4 py-3 text-[15px] font-semibold text-fg">
        What is happening
      </h2>
      <ol aria-live="polite" className="flex flex-col gap-3 px-4 py-4">
        {lines.map((line, i) => (
          <li key={line.key} className="af-step-enter grid grid-cols-[12px_minmax(0,1fr)] items-baseline gap-3 text-[15px] leading-relaxed">
            <i
              aria-hidden
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ background: i === lines.length - 1 || line.tone !== "live" ? TONE_COLOR[line.tone] : "var(--af-border)" }}
            />
            <span className={i === lines.length - 1 ? "text-fg" : "text-fg-2"}>{line.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
