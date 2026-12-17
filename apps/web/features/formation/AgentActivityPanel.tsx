"use client";
import {
  ArrowUpRight,
  Bot,
  Check,
  File,
  Globe,
  MessageSquare,
  Pencil,
  Play,
  Search,
  Terminal,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chevron, FormationMark } from "@/components/brand/FormationMark";
import { agentSteps, fileChanges, type AgentStep, type FileChange, type StepIcon } from "@/lib/formation";
import { agentTint } from "@/lib/graph";
import type { AgentRead, EventRead, TaskRead } from "@/lib/types";

const ICONS: Record<StepIcon, LucideIcon> = {
  file: File,
  edit: Pencil,
  term: Terminal,
  search: Search,
  web: Globe,
  msg: MessageSquare,
  send: ArrowUpRight,
  check: Check,
  fail: X,
  agent: Bot,
  tool: Wrench,
  start: Play,
};

type Tab = "activity" | "files";

interface AgentActivityPanelProps {
  agent: AgentRead | null;
  agents: readonly AgentRead[];
  tasks: readonly TaskRead[];
  events: readonly EventRead[];
  runStartedAt: string | null;
  /** The agent works now: the last step gets a caret and new steps scroll into view. */
  working: boolean;
  onOpenDetails: (agentId: string) => void;
  className?: string;
}

function StepRow({ step, fresh, last }: { step: AgentStep; fresh: boolean; last: boolean }) {
  const Icon = ICONS[step.icon];
  const color = step.tone === "done" ? "var(--af-green)" : step.tone === "fail" ? "var(--af-red)" : "var(--af-text-2)";
  return (
    <li className={`grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-3 py-2 text-[13px] leading-snug ${fresh ? "af-step-enter" : ""}`}>
      <span className="flex h-5 w-5 items-center justify-center rounded-md bg-panel-2" style={{ color }}>
        <Icon aria-hidden size={12} strokeWidth={2} />
      </span>
      <span className={`min-w-0 break-words text-fg ${last ? "af-caret" : ""}`}>
        {step.text}
        {step.code ? <span className="ml-1.5 font-mono text-[12px] text-fg-2">{step.code}</span> : null}
        {step.tone === "fail" ? <span className="ml-1.5 text-red">failed</span> : null}
      </span>
      <time className="font-mono text-[12px] text-fg-3 tabular-nums">{step.time}</time>
    </li>
  );
}

function DiffCard({ change }: { change: FileChange }) {
  return (
    <div className="overflow-hidden rounded-[10px] border border-line-soft bg-panel">
      <div className="flex items-center justify-between gap-3 border-b border-line-soft px-3 py-2 font-mono text-[12px]">
        <span className="min-w-0 truncate text-fg-2" title={change.path}>
          {change.path}
        </span>
        <span className="shrink-0 tabular-nums">
          {change.newFile ? <span className="mr-2 font-sans text-fg-3">new file</span> : null}
          {change.measured ? (
            <>
              <span className="text-green">+{change.added}</span> <span className="text-red">−{change.removed}</span>
            </>
          ) : null}
        </span>
      </div>
      {change.preview.length ? (
        <div className="py-1.5 font-mono text-[12px] leading-[1.7]">
          {change.preview.map((line, i) => (
            <div
              key={`${change.lastSeq}-${i}`}
              className="af-step-enter overflow-hidden px-3 whitespace-pre text-fg"
              style={{ background: line.kind === "add" ? "var(--af-add-bg)" : "var(--af-del-bg)", animationDelay: `${i * 40}ms` }}
            >
              <b className="inline-block w-3.5 font-medium" style={{ color: line.kind === "add" ? "var(--af-green)" : "var(--af-red)" }}>
                {line.kind === "add" ? "+" : "−"}
              </b>
              {line.text}
            </div>
          ))}
        </div>
      ) : (
        <p className="px-3 py-2 text-[12px] text-fg-3">
          Edited {change.edits} time{change.edits === 1 ? "" : "s"}. This run has no line preview.
        </p>
      )}
    </div>
  );
}

/** The selected agent: its live steps and the files it changes. */
export function AgentActivityPanel({ agent, agents, tasks, events, runStartedAt, working, onOpenDetails, className = "" }: AgentActivityPanelProps) {
  const [tab, setTab] = useState<Tab>("activity");
  const names = useMemo(() => new Map(agents.map((a) => [a.id, a.name])), [agents]);
  const steps = useMemo(() => (agent ? agentSteps(events, agent.id, names, runStartedAt) : []), [agent, events, names, runStartedAt]);
  const files = useMemo(() => (agent ? fileChanges(events, agent.id) : []), [agent, events]);
  const task = agent ? (tasks.find((t) => t.id === agent.current_task_id) ?? tasks.find((t) => t.assigned_agent_id === agent.id)) : undefined;

  // Steps that exist when an agent is first shown do not animate; later ones enter from below.
  const [seen, setSeen] = useState<{ id: string | null; count: number }>({ id: null, count: 0 });
  if (agent && seen.id !== agent.id) setSeen({ id: agent.id, count: steps.length });
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!working || tab !== "activity") return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [steps.length, working, tab]);

  if (!agent) {
    return (
      <aside aria-label="Selected agent" className={`af-panel flex flex-col items-center justify-center gap-2 p-6 text-center ${className}`}>
        <p className="text-[13px] text-fg-2">Select an agent in the graph to see its steps and the files it changes.</p>
      </aside>
    );
  }

  const tint = agentTint(agent);
  const isRoot = !agent.parent_agent_id;
  return (
    <aside aria-label={`Agent ${agent.name}`} className={`af-panel flex min-h-0 flex-col ${className}`}>
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-3">
        <span className="af-node-tile" style={{ color: `var(--af-tint-${tint})`, background: `var(--af-tint-${tint}-bg)` }}>
          {isRoot ? <FormationMark size={18} /> : <Chevron size={16} />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-fg">{agent.name}</h2>
          <p className="truncate text-[12px] text-fg-3">{task?.title ?? agent.role}</p>
        </div>
        <button type="button" className="af-btn" onClick={() => onOpenDetails(agent.id)}>
          Details
        </button>
      </div>
      <div role="tablist" aria-label="Agent views" className="flex gap-1 border-b border-line-soft px-3">
        {(
          [
            ["activity", "Activity"],
            ["files", files.length ? `Files (${files.length})` : "Files"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px border-b-2 px-2 py-2.5 text-[13px] ${tab === id ? "border-fg text-fg" : "border-transparent text-fg-2 hover:text-fg"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "activity" ? (
        steps.length ? (
          <ol ref={listRef} aria-label={`${agent.name} activity`} className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
            {steps.map((step, i) => (
              <StepRow key={step.key} step={step} fresh={seen.id === agent.id && i >= seen.count} last={working && i === steps.length - 1} />
            ))}
          </ol>
        ) : (
          <p className="px-4 py-4 text-[13px] text-fg-3">
            {working ? "The agent is starting. Its steps show here as it works." : "No steps recorded for this agent."}
          </p>
        )
      ) : files.length ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
          {files.map((f) => (
            <DiffCard key={f.path} change={f} />
          ))}
        </div>
      ) : (
        <p className="px-4 py-4 text-[13px] text-fg-3">This agent has not changed any files.</p>
      )}
    </aside>
  );
}
