"use client";
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeMouseHandler,
  type NodeTypes,
} from "@xyflow/react";
import { Network } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { Panel } from "@/components/ui/Panel";
import { useNow } from "@/hooks/useNow";
import { useTheme } from "@/hooks/useTheme";
import { eventLink } from "@/lib/events";
import { toMs } from "@/lib/format";
import { currentActions } from "@/lib/formation";
import { buildGraph, cardsPerRow, type FormationEdge, type FormationNode, type PlannedAgent } from "@/lib/graph";
import type { AgentRead, EventRead, TaskRead } from "@/lib/types";
import { AgentNode, FinalNode, FormationEdgeComponent, PlannedNode } from "./AgentNode";
import { NetworkLegend } from "./NetworkLegend";

const nodeTypes: NodeTypes = { agent: AgentNode, planned: PlannedNode, final: FinalNode } as unknown as NodeTypes;
const edgeTypes: EdgeTypes = { formation: FormationEdgeComponent } as unknown as EdgeTypes;

/** A message line pulses for this long after the message. */
const RECENT_MESSAGE_MS = 6000;
/** The cards' slide to new slots takes 500 ms; fit again after it. */
const SETTLE_MS = 600;

export interface AgentNetworkPanelProps {
  agents: AgentRead[];
  tasks: TaskRead[];
  events: EventRead[];
  runEnded: boolean;
  live: boolean;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string | null, open?: boolean) => void;
  className?: string;
  /** Agents that wait for your approval. */
  waiting?: ReadonlySet<string>;
  /** Planned agents of a coding run that have not started. */
  planned?: readonly PlannedAgent[];
  /** The final answer node, when the run is done. */
  final?: { label: string; detail: string | null } | null;
  /** The Simple view: bigger cards, plain names, no models or tokens. */
  simple?: boolean;
  title?: string;
}

/**
 * Agents that appeared after the graph was first shown. Their node flies out of its parent once: the CSS
 * animation runs when the node mounts, so the flag can stay on.
 */
function useSpawning(agents: readonly AgentRead[]): ReadonlySet<string> {
  const [known] = useState(() => new Set(agents.map((a) => a.id)));
  const freshKey = agents
    .filter((a) => !known.has(a.id))
    .map((a) => a.id)
    .join(",");
  return useMemo(() => new Set(freshKey ? freshKey.split(",") : []), [freshKey]);
}

/**
 * The width of an element, kept up to date while the panel resizes. It takes a callback ref, so it starts
 * measuring when the element appears (the graph replaces the empty state later).
 */
function useWidth(): [number, (el: HTMLElement | null) => void] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver((entries) => setWidth(Math.round(entries[0]?.contentRect?.width ?? el.clientWidth)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [width, setEl];
}

/** Free space around the graph. One plain number left no space at the sides of a wide team. */
const FIT_SPACE = { x: "24px", y: "16px" } as const;

function FormationCanvas(props: AgentNetworkPanelProps & { follow: boolean; width: number }) {
  const { agents, tasks, events, runEnded, live, selectedAgentId, onSelectAgent, waiting, planned, final, simple = false, follow, width } = props;
  // A wide team wraps into rows, so the cards stay readable in a narrow panel.
  const maxPerRow = cardsPerRow(width, simple);
  const { fitView } = useReactFlow();
  const [theme] = useTheme();
  const now = useNow(live && !runEnded, 1000);
  const spawning = useSpawning(agents);
  // The final answer draws itself only when the run ends while you watch, not for old runs.
  const [startedLive] = useState(!runEnded);
  const finalFresh = startedLive && runEnded;

  // Message pairs with a message in the last few seconds. A pulse runs along their line.
  const recentKey = useMemo(() => {
    if (!live || runEnded) return "";
    const pairs = new Set<string>();
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const e = events[i];
      const ms = toMs(e.timestamp);
      if (ms === null || now - ms > RECENT_MESSAGE_MS) break;
      const link = eventLink(e);
      if (link?.kind === "message") pairs.add(`${link.from}|${link.to}`);
    }
    return [...pairs].sort().join(",");
  }, [events, now, live, runEnded]);

  const actions = useMemo(() => currentActions(events), [events]);
  const graph = useMemo(
    () =>
      buildGraph({
        agents,
        tasks,
        events,
        selectedAgentId,
        search: "",
        runEnded,
        recentMessagePairs: new Set(recentKey ? recentKey.split(",") : []),
        waiting,
        actions,
        planned,
        final: final ? { ...final, fresh: finalFresh } : null,
        spawning,
        simple,
        maxPerRow,
      }),
    [agents, tasks, events, selectedAgentId, runEnded, recentKey, waiting, actions, planned, final, finalFresh, spawning, simple, maxPerRow],
  );

  // Follow live: fit the view when the formation grows and when rows wrap. React Flow waits for the nodes
  // to be measured before it fits. (useNodesInitialized stays false in React Flow 13 here, so it is not used.)
  const nodeCount = graph.nodes.length;
  useEffect(() => {
    if (nodeCount === 0 || !follow) return;
    const fit = () => void fitView({ padding: FIT_SPACE, duration: 300, maxZoom: 1.1 });
    const frame = requestAnimationFrame(fit);
    // Once more after the cards are measured and have slid to their new slots (500 ms transition).
    const later = window.setTimeout(fit, SETTLE_MS);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(later);
    };
  }, [nodeCount, fitView, follow, maxPerRow]);

  const onNodeClick: NodeMouseHandler<FormationNode> = (_event, node) => {
    if (node.type === "agent") onSelectAgent(node.id);
  };
  const onNodeDoubleClick: NodeMouseHandler<FormationNode> = (_event, node) => {
    if (node.type === "agent") onSelectAgent(node.id, true);
  };

  return (
    <ReactFlow<FormationNode, FormationEdge>
      nodes={graph.nodes}
      edges={graph.edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodeClick={onNodeClick}
      onNodeDoubleClick={onNodeDoubleClick}
      nodesDraggable={false}
      nodesConnectable={false}
      edgesFocusable={false}
      fitView
      fitViewOptions={{ padding: FIT_SPACE, maxZoom: 1.1 }}
      minZoom={0.2}
      maxZoom={1.75}
      forceColorMode={theme}
      proOptions={{ hideAttribution: true }}
      className="af-flow af-formation"
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--af-dot)" />
      <Controls showInteractive={false} position="bottom-left" />
    </ReactFlow>
  );
}

/** The live formation: the orchestrator at the apex, the agents it starts fan out below it. */
export function AgentNetworkPanel(props: AgentNetworkPanelProps) {
  const { agents, className = "", title = "Agent Network", planned } = props;
  const [follow, setFollow] = useState(true);
  const [width, canvasRef] = useWidth();
  const empty = agents.length === 0;

  return (
    <ReactFlowProvider>
      <Panel
        id={props.simple ? "agents-at-work" : "agent-network"}
        title={title}
        className={className}
        bodyClassName="flex flex-col"
        actions={
          empty ? null : (
            <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-fg-2">
              <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="accent-[var(--af-live)]" />
              Follow live
            </label>
          )
        }
      >
        {empty ? (
          <EmptyState icon={<Network size={22} />} title={planned?.length ? "The plan is ready" : "No agents in this run yet"} className="flex-1">
            Agents appear here when the orchestrator starts them. Each one flies out of the orchestrator, and you see what it does.
          </EmptyState>
        ) : (
          <div ref={canvasRef} className="relative min-h-[320px] flex-1" aria-label="Agent network graph" role="region">
            {/* Wait for the panel width, so the first layout already has the right rows (no slide on load). */}
            {width > 0 ? <FormationCanvas {...props} follow={follow} width={width} /> : null}
          </div>
        )}
        {props.simple ? null : (
          <div className="border-t border-line-soft">
            <NetworkLegend />
          </div>
        )}
      </Panel>
    </ReactFlowProvider>
  );
}
