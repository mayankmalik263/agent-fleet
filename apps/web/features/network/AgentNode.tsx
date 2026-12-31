"use client";
import { BaseEdge, getBezierPath, Handle, Position, type EdgeProps, type NodeProps } from "@xyflow/react";
import { Check, Clock, Loader, Pause, ShieldAlert, X } from "lucide-react";
import { memo, type CSSProperties } from "react";
import { Chevron, FormationMark } from "@/components/brand/FormationMark";
import { BrandMark } from "@/components/workbench/BrandMark";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { NodeState } from "@/lib/formation";
import type { AgentFlowNode, FinalFlowNode, FormationEdge, PlannedFlowNode } from "@/lib/graph";

function StateIcon({ state }: { state: NodeState }) {
  switch (state) {
    case "working":
      return (
        <svg viewBox="0 0 24 24" width={14} height={14} aria-hidden fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
          <path className="af-spinner" d="M21 12a9 9 0 1 1-6.2-8.6" />
        </svg>
      );
    case "waits":
      return <ShieldAlert aria-hidden size={14} />;
    case "done":
      return <Check aria-hidden size={14} strokeWidth={2.4} />;
    case "failed":
      return <X aria-hidden size={14} strokeWidth={2.2} />;
    case "stopped":
      return <Pause aria-hidden size={14} />;
    case "waiting":
      return <Loader aria-hidden size={14} />;
    default:
      return <Clock aria-hidden size={14} />;
  }
}

/** The tool that an agent runs on, when the run used an account. */
function engineOf(provider: string, account: string | null | undefined): string | null {
  if (provider === "chatgpt_codex") return "codex";
  if (provider.startsWith("engine_")) return provider.slice(7);
  return account ? "claude" : null;
}

const tintStyle = (tint: number): CSSProperties => ({ color: `var(--af-tint-${tint})`, background: `var(--af-tint-${tint}-bg)` });

/** One agent of the formation. A light runs round it while it works. */
function AgentNodeView({ data }: NodeProps<AgentFlowNode>) {
  const { agent, state, stateText, tint, tokens, stats, selected, dimmed, matched, simple, spawnFrom } = data;
  const isRoot = !agent.parent_agent_id;
  const engine = engineOf(agent.provider, agent.account_label);
  const name = simple && isRoot ? "Planner" : agent.name;
  const style = spawnFrom ? ({ "--af-from-x": `${spawnFrom.x}px`, "--af-from-y": `${spawnFrom.y}px` } as CSSProperties) : undefined;

  return (
    <div
      className={`af-node ${spawnFrom ? "af-spawn" : ""}`}
      data-state={state}
      data-selected={selected || matched}
      data-dimmed={dimmed}
      data-simple={simple}
      style={style}
      data-testid={`agent-node-${agent.id}`}
    >
      {state === "working" ? <span aria-hidden className="af-beamring" /> : null}
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3">
        <span className="af-node-tile" style={tintStyle(tint)}>
          {engine ? <BrandMark engine={engine} size={16} /> : isRoot ? <FormationMark size={18} /> : <Chevron size={16} />}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[14px] leading-tight font-semibold text-fg" title={agent.name}>
            {name}
          </div>
          {simple ? null : <div className="truncate text-[12px] text-fg-3">{[agent.account_label, agent.model_alias].filter(Boolean).join(" · ")}</div>}
        </div>
        {!simple && tokens ? (
          <span className="text-[12px] text-fg-2 tabular-nums" aria-label={`${tokens.long} tokens`} title={`${tokens.long} tokens`}>
            {tokens.short}
          </span>
        ) : null}
      </div>
      <div className="af-node-state" aria-live={state === "waits" ? "polite" : undefined}>
        <StateIcon state={state} />
        <span title={stateText}>{stateText}</span>
      </div>
      {stats.currentProgress !== null && state === "working" && !simple ? (
        <ProgressBar value={stats.currentProgress} color="var(--af-live)" label={`Task progress for ${agent.name}`} />
      ) : null}
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}

/** An agent that the plan names but that has not started. */
function PlannedNodeView({ data }: NodeProps<PlannedFlowNode>) {
  return (
    <div className="af-node af-appear" data-state="planned" data-simple={data.simple} data-testid={`planned-node-${data.name}`}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <span className="truncate text-[14px] font-semibold text-fg-2">{data.name}</span>
      <span className="line-clamp-2 text-[13px] leading-snug text-fg-3">{data.description || "Planned"}</span>
    </div>
  );
}

/** The final answer grows out of the bottom of the formation. */
function FinalNodeView({ data }: NodeProps<FinalFlowNode>) {
  return (
    <a
      href="#final-report"
      className={`af-node ${data.fresh ? "af-appear" : ""} flex-row items-center gap-3 no-underline`}
      data-state="done"
      style={{ width: 270 }}
      data-testid="final-node"
    >
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <span className="af-node-tile" style={{ color: "var(--af-green)", background: "var(--af-done-soft)" }}>
        <Check aria-hidden size={16} strokeWidth={2.4} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[14px] font-semibold text-fg">{data.label}</span>
        {data.detail ? <span className="truncate font-mono text-[12px] text-fg-2">{data.detail}</span> : null}
      </span>
    </a>
  );
}

/** A line of the formation. It draws itself for a new agent; pulses travel along it while work flows. */
function FormationEdgeView({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, label }: EdgeProps<FormationEdge>) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const kind = data?.kind ?? "delegation";
  return (
    <>
      {/* An invisible wide path keeps React Flow's edge hit area. */}
      <BaseEdge id={id} path={path} style={{ stroke: "transparent" }} />
      <path className={`af-edge-line ${data?.draw ? "af-edge-draw" : ""}`} data-kind={kind} d={path} pathLength={1} />
      {data?.active ? (
        <path className="af-edge-pulse" data-tone={data.tone} data-once={kind === "final" ? "" : undefined} d={path} pathLength={1} />
      ) : null}
      {label ? (
        <text x={labelX} y={labelY - 6} textAnchor="middle" className="fill-[var(--af-text-2)] text-[11px]">
          {label}
        </text>
      ) : null}
    </>
  );
}

export const AgentNode = memo(AgentNodeView);
export const PlannedNode = memo(PlannedNodeView);
export const FinalNode = memo(FinalNodeView);
export const FormationEdgeComponent = memo(FormationEdgeView);
