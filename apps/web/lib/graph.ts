// Build the live formation graph (React Flow nodes and edges) from run data. Pure functions, no React.
// The orchestrator sits at the apex; the agents it starts fan out below it, like the chevrons of the logo.
import type { Edge, Node } from "@xyflow/react";
import { eventLink } from "./events";
import { formatCount, formatTokens } from "./format";
import { nodeState, stateText, type NodeState } from "./formation";
import { hierarchicalLayout, type LayoutOptions } from "./layout";
import type { AgentRead, EventRead, TaskRead } from "./types";

export interface AgentTaskStats {
  total: number;
  completed: number;
  /** Progress of the agent's current task, only when the API reports one. */
  currentProgress: number | null;
  currentTaskTitle: string | null;
}

export function taskStatsByAgent(agents: readonly AgentRead[], tasks: readonly TaskRead[]): Map<string, AgentTaskStats> {
  const stats = new Map<string, AgentTaskStats>();
  for (const agent of agents) stats.set(agent.id, { total: 0, completed: 0, currentProgress: null, currentTaskTitle: null });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const task of tasks) {
    if (!task.assigned_agent_id) continue;
    const s = stats.get(task.assigned_agent_id);
    if (!s) continue;
    s.total += 1;
    if (task.status === "completed") s.completed += 1;
  }
  for (const agent of agents) {
    const s = stats.get(agent.id) as AgentTaskStats;
    const current =
      (agent.current_task_id ? byId.get(agent.current_task_id) : undefined) ??
      tasks.find((t) => t.assigned_agent_id === agent.id && t.status === "in_progress");
    if (current) {
      s.currentTaskTitle = current.title;
      s.currentProgress = current.progress_percentage;
    }
  }
  return stats;
}

export type AgentNodeData = {
  agent: AgentRead;
  state: NodeState;
  /** The line under the name: what the agent does now. */
  stateText: string;
  /** Identity tint 0 to 4 (0 is the orchestrator). Always shown with the name. */
  tint: number;
  /** Short token total, and the long form for screen readers. */
  tokens: { short: string; long: string } | null;
  stats: AgentTaskStats;
  selected: boolean;
  /** The node is not related to the selected agent. */
  dimmed: boolean;
  /** The node matches the agent search. */
  matched: boolean;
  /** The Simple view hides the model and the tokens. */
  simple: boolean;
  /** Set while the agent flies out of its parent: the start offset from its slot. */
  spawnFrom: { x: number; y: number } | null;
  /** The run is terminal: live indicators stop. */
  runEnded: boolean;
};

export type PlannedNodeData = { name: string; description: string; simple: boolean };
export type FinalNodeData = { label: string; detail: string | null; fresh: boolean; simple: boolean };

export type AgentFlowNode = Node<AgentNodeData, "agent">;
export type PlannedFlowNode = Node<PlannedNodeData, "planned">;
export type FinalFlowNode = Node<FinalNodeData, "final">;
export type FormationNode = AgentFlowNode | PlannedFlowNode | FinalFlowNode;

export type FormationEdgeData = {
  kind: "delegation" | "planned" | "message" | "final";
  /** Pulses travel along the line. */
  active: boolean;
  tone: "live" | "done";
  /** The line draws itself (a new agent or the final answer). */
  draw: boolean;
};
export type FormationEdge = Edge<FormationEdgeData, "formation">;

/** An agent that the plan names but that has not started yet. */
export interface PlannedAgent {
  name: string;
  description: string;
}

export interface GraphInput {
  agents: readonly AgentRead[];
  tasks: readonly TaskRead[];
  events: readonly EventRead[];
  selectedAgentId: string | null;
  search: string;
  runEnded: boolean;
  /** Message pairs "sender|receiver" that had a message very recently. */
  recentMessagePairs?: ReadonlySet<string>;
  /** Agents that wait for your approval. */
  waiting?: ReadonlySet<string>;
  /** What each agent does now (from currentActions). */
  actions?: ReadonlyMap<string, string>;
  /** Planned agents of a coding run that are not started yet. They show as dashed outlines. */
  planned?: readonly PlannedAgent[];
  /** Show the final answer node under the formation. */
  final?: { label: string; detail: string | null; fresh: boolean } | null;
  /** Agents that are flying out of their parent now. */
  spawning?: ReadonlySet<string>;
  /** Pulses stop while you have to answer an approval. */
  paused?: boolean;
  simple?: boolean;
  /** The most children of one agent in a row (from the panel width). Default: no limit. */
  maxPerRow?: number;
  layout?: LayoutOptions;
}

export const NODE_WIDTH = 216;
export const SIMPLE_NODE_WIDTH = 236;
const NODE_HEIGHT = 92;
const FINAL_WIDTH = 270;

const H_GAP = 40;
/** Fit the graph so that cards stay readable: not below this zoom when the panel can wrap rows. */
const READABLE_ZOOM = 0.7;
/** Share of the panel width that fitView keeps free on each side. */
export const FIT_PADDING = 0.08;

export function formationLayout(simple: boolean, maxPerRow?: number): LayoutOptions {
  return { nodeWidth: simple ? SIMPLE_NODE_WIDTH : NODE_WIDTH, nodeHeight: NODE_HEIGHT, hGap: H_GAP, vGap: 96, rowGap: 32, maxPerRow };
}

/** How many agent cards fit side by side in a panel this wide at a readable zoom (at least 2). */
export function cardsPerRow(panelWidth: number, simple: boolean): number {
  const usable = (panelWidth * (1 - 2 * FIT_PADDING)) / READABLE_ZOOM;
  const card = (simple ? SIMPLE_NODE_WIDTH : NODE_WIDTH) + H_GAP;
  return Math.max(2, Math.floor((usable + H_GAP) / card));
}

export function agentMatches(agent: AgentRead, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return false;
  return [agent.name, agent.role, agent.model_alias].some((v) => v.toLowerCase().includes(q));
}

/** Agents directly related to the selected one: itself, its parent and its children. */
export function relatedAgentIds(agents: readonly AgentRead[], selectedId: string | null): Set<string> {
  const related = new Set<string>();
  if (!selectedId) return related;
  related.add(selectedId);
  const selected = agents.find((a) => a.id === selectedId);
  if (selected?.parent_agent_id) related.add(selected.parent_agent_id);
  for (const a of agents) if (a.parent_agent_id === selectedId) related.add(a.id);
  return related;
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** A stable identity tint per agent name. The root agent is neutral. */
export function agentTint(agent: Pick<AgentRead, "name" | "parent_agent_id">): number {
  return agent.parent_agent_id ? 1 + (hash(agent.name) % 4) : 0;
}

function tokenLabels(agent: AgentRead): { short: string; long: string } | null {
  const long = formatTokens(agent.input_tokens, agent.output_tokens);
  if (!long) return null;
  const total = (agent.input_tokens ?? 0) + (agent.output_tokens ?? 0);
  return { short: formatCount(total), long };
}

export function buildGraph(input: GraphInput): { nodes: FormationNode[]; edges: FormationEdge[] } {
  const { agents, tasks, events, selectedAgentId, search, runEnded, recentMessagePairs } = input;
  const simple = input.simple ?? false;
  const waiting = input.waiting ?? new Set<string>();
  const paused = (input.paused ?? false) || waiting.size > 0;
  const ids = new Set(agents.map((a) => a.id));
  const root = agents.find((a) => !a.parent_agent_id || !ids.has(a.parent_agent_id)) ?? null;
  const planned = root ? (input.planned ?? []) : [];
  const plannedId = (name: string) => `plan:${name}`;

  const layout = input.layout ?? formationLayout(simple, input.maxPerRow);
  const positions = hierarchicalLayout(
    [
      ...agents.map((a) => ({ id: a.id, parentId: a.parent_agent_id })),
      ...planned.map((p) => ({ id: plannedId(p.name), parentId: root?.id ?? null })),
    ],
    layout,
  );
  const stats = taskStatsByAgent(agents, tasks);
  const related = relatedAgentIds(agents, selectedAgentId);
  const states = new Map(agents.map((a) => [a.id, nodeState(a, waiting, runEnded)]));
  const activeChildren = new Map<string, number>();
  for (const a of agents) {
    const st = states.get(a.id);
    if (a.parent_agent_id && (st === "working" || st === "waits" || st === "queued")) {
      activeChildren.set(a.parent_agent_id, (activeChildren.get(a.parent_agent_id) ?? 0) + 1);
    }
  }

  const nodes: FormationNode[] = agents.map((agent) => {
    const pos = positions[agent.id] ?? { x: 0, y: 0 };
    const state = states.get(agent.id) as NodeState;
    const parentPos = agent.parent_agent_id ? positions[agent.parent_agent_id] : undefined;
    const spawnFrom = input.spawning?.has(agent.id) && parentPos ? { x: parentPos.x - pos.x, y: parentPos.y - pos.y } : null;
    return {
      id: agent.id,
      type: "agent",
      position: pos,
      draggable: false,
      connectable: false,
      selected: agent.id === selectedAgentId,
      ariaLabel: `Agent ${agent.name}, ${agent.role}, ${stateText(state, input.actions?.get(agent.id), agent === root, activeChildren.get(agent.id) ?? 0)}`,
      data: {
        agent,
        state,
        stateText: stateText(state, input.actions?.get(agent.id), agent === root, activeChildren.get(agent.id) ?? 0),
        tint: agentTint(agent),
        tokens: tokenLabels(agent),
        stats: stats.get(agent.id) as AgentTaskStats,
        selected: agent.id === selectedAgentId,
        dimmed: !!selectedAgentId && !related.has(agent.id),
        matched: agentMatches(agent, search),
        simple,
        spawnFrom,
        runEnded,
      },
    };
  });

  for (const p of planned) {
    nodes.push({
      id: plannedId(p.name),
      type: "planned",
      position: positions[plannedId(p.name)] ?? { x: 0, y: 0 },
      draggable: false,
      connectable: false,
      selectable: false,
      ariaLabel: `Planned agent ${p.name}`,
      data: { name: p.name, description: p.description, simple },
    });
  }

  const edges: FormationEdge[] = [];
  const touchesSelection = (a: string, b: string) => !!selectedAgentId && (a === selectedAgentId || b === selectedAgentId);
  const dimmedEdge = (a: string, b: string) => !!selectedAgentId && !touchesSelection(a, b);

  // Delegation lines: parent to child. Pulses travel while the child works or a message is new.
  const delegationPairs = new Set<string>();
  for (const agent of agents) {
    const parent = agent.parent_agent_id;
    if (!parent || !ids.has(parent) || parent === agent.id) continue;
    delegationPairs.add(`${parent}|${agent.id}`);
    const state = states.get(agent.id);
    const recent = !!recentMessagePairs?.has(`${parent}|${agent.id}`) || !!recentMessagePairs?.has(`${agent.id}|${parent}`);
    edges.push({
      id: `d:${parent}:${agent.id}`,
      source: parent,
      target: agent.id,
      type: "formation",
      className: dimmedEdge(parent, agent.id) ? "af-edge-dim" : undefined,
      ariaLabel: "Delegation",
      data: {
        kind: "delegation",
        active: !runEnded && !paused && (state === "working" || recent),
        tone: "live",
        draw: !!input.spawning?.has(agent.id),
      },
    });
  }
  for (const p of planned) {
    edges.push({
      id: `p:${root?.id}:${p.name}`,
      source: root?.id ?? "",
      target: plannedId(p.name),
      type: "formation",
      data: { kind: "planned", active: false, tone: "live", draw: false },
    });
  }

  // Task delegations and messages between agents that are not parent and child.
  const sidePairs = new Map<string, number>();
  for (const task of tasks) {
    const from = task.created_by_agent_id;
    const to = task.assigned_agent_id;
    if (!from || !to || from === to || !ids.has(from) || !ids.has(to)) continue;
    const key = `${from}|${to}`;
    if (!delegationPairs.has(key) && !sidePairs.has(key)) sidePairs.set(key, 0);
  }
  for (const e of events) {
    const link = eventLink(e);
    if (link?.kind !== "message" || !ids.has(link.from) || !ids.has(link.to)) continue;
    const key = `${link.from}|${link.to}`;
    if (delegationPairs.has(key) || delegationPairs.has(`${link.to}|${link.from}`)) continue;
    sidePairs.set(key, (sidePairs.get(key) ?? 0) + 1);
  }
  for (const [key, count] of sidePairs) {
    const [from, to] = key.split("|");
    const recent = recentMessagePairs?.has(key) ?? false;
    edges.push({
      id: `m:${from}:${to}`,
      source: from,
      target: to,
      type: "formation",
      label: count > 0 && touchesSelection(from, to) ? `${count} message${count === 1 ? "" : "s"}` : undefined,
      className: dimmedEdge(from, to) ? "af-edge-dim" : undefined,
      ariaLabel: `${count} messages`,
      data: { kind: "message", active: recent && !runEnded && !paused, tone: "live", draw: false },
    });
  }

  // The final answer grows out of the bottom of the formation. Every agent without children leads to it.
  if (input.final && root) {
    const width = simple ? SIMPLE_NODE_WIDTH : NODE_WIDTH;
    let bottom = 0;
    for (const n of nodes) bottom = Math.max(bottom, n.position.y);
    const rootPos = positions[root.id] ?? { x: 0, y: 0 };
    nodes.push({
      id: "final",
      type: "final",
      position: { x: rootPos.x + width / 2 - FINAL_WIDTH / 2, y: bottom + NODE_HEIGHT + layout.vGap },
      draggable: false,
      connectable: false,
      ariaLabel: input.final.label,
      data: { ...input.final, simple },
    });
    const parents = new Set(agents.map((a) => a.parent_agent_id).filter(Boolean));
    const leaves = agents.filter((a) => !parents.has(a.id));
    for (const leaf of leaves.length ? leaves : [root]) {
      edges.push({
        id: `f:${leaf.id}`,
        source: leaf.id,
        target: "final",
        type: "formation",
        data: { kind: "final", active: input.final.fresh, tone: "done", draw: input.final.fresh },
      });
    }
  }

  return { nodes, edges };
}
