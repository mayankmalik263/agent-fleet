// The live formation: what each agent is doing now, the steps of the run, file changes, and a plain
// story of the run for the Simple view. Pure functions, no React.
import { payloadString, payloadValue } from "./events";
import { toMs, truncate } from "./format";
import { AGENT_TERMINAL, type AgentRead, type ApprovalRead, type EventRead, type RunRead } from "./types";

/** How an agent looks in the graph. Colour is state only. */
export type NodeState = "planned" | "queued" | "working" | "waiting" | "waits" | "done" | "failed" | "stopped";

/**
 * Agents that wait for one of your approvals in this run. Some approvals have no agent ID (the orchestrator's
 * own commands): they go to the agent with the same name, else to the orchestrator.
 */
export function waitingAgentIds(
  approvals: readonly ApprovalRead[] | undefined,
  runId: string,
  agents: readonly Pick<AgentRead, "id" | "name" | "parent_agent_id">[] = [],
): Set<string> {
  const ids = new Set<string>();
  const root = agents.find((a) => !a.parent_agent_id);
  for (const a of approvals ?? []) {
    if (a.run_id !== runId || a.status !== "pending") continue;
    const id = a.requested_by_agent_id ?? agents.find((x) => x.name === a.agent_name)?.id ?? root?.id;
    if (id) ids.add(id);
  }
  return ids;
}

export function nodeState(agent: AgentRead, waiting: ReadonlySet<string>, runEnded: boolean): NodeState {
  if (waiting.has(agent.id)) return "waits";
  switch (agent.status) {
    case "completed":
      return "done";
    case "failed":
      return "failed";
    case "cancelled":
      return "stopped";
    case "running":
    case "reviewing":
      return runEnded ? "stopped" : "working";
    case "waiting":
      return runEnded ? "stopped" : "waiting";
    default:
      return runEnded ? "stopped" : "queued";
  }
}

const REPORTING_TOOL = "mcp__agent-fleet__";

/** "file_path=D:\x\shop\cart.py" gives ["file_path", "D:\x\shop\cart.py"]. */
function summaryParts(summary: string | null): [string, string] | null {
  if (!summary) return null;
  const eq = summary.indexOf("=");
  if (eq <= 0) return null;
  return [summary.slice(0, eq), summary.slice(eq + 1)];
}

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 1 ? parts.slice(-2).join("/") : (parts[0] ?? path);
}

/** One short line for a tool call: "Editing shop/cart.py", "Running pytest -q". */
export function toolAction(toolName: string, summary: string | null): string {
  const parts = summaryParts(summary);
  const value = parts?.[1] ?? "";
  const file = value && (parts?.[0] === "file_path" || parts?.[0] === "path") ? baseName(value) : "";
  switch (toolName) {
    case "Read":
      return file ? `Reading ${file}` : "Reading files";
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return file ? `Editing ${file}` : "Editing a file";
    case "Write":
      return file ? `Writing ${file}` : "Writing a file";
    case "Bash":
      return value ? `Running ${truncate(value, 48)}` : "Running a command";
    case "Grep":
    case "Glob":
      return value ? `Searching for ${truncate(value, 40)}` : "Searching the files";
    case "WebFetch":
      return "Reading a web page";
    case "WebSearch":
      return value ? `Searching the web for ${truncate(value, 36)}` : "Searching the web";
    case "Agent":
    case "Task":
      return "Starting an agent";
    case "TodoWrite":
      return "Updating its to-do list";
    default:
      return `Using ${toolName.replace(/^mcp__/, "").replace(/__/g, " ")}`;
  }
}

/** What each agent did last, from the event log. Used for the line on a working node. */
export function currentActions(events: readonly EventRead[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of events) {
    if (!e.agent_id) continue;
    if (e.event_type === "tool.started") {
      const tool = payloadString(e, "tool_name") ?? "tool";
      if (tool.startsWith(REPORTING_TOOL)) continue;
      out.set(e.agent_id, toolAction(tool, payloadString(e, "input_summary")));
    } else if (e.event_type === "message.sent") {
      out.set(e.agent_id, "Sending a message");
    }
  }
  return out;
}

export function stateText(state: NodeState, action: string | undefined, isRoot: boolean, activeChildren: number): string {
  switch (state) {
    case "planned":
      return "Planned";
    case "queued":
      return "Starting";
    case "working":
      if (isRoot && activeChildren > 0) return `Watching ${activeChildren} agent${activeChildren === 1 ? "" : "s"}`;
      return action ?? "Working";
    case "waiting":
      return isRoot && activeChildren > 0 ? `Watching ${activeChildren} agent${activeChildren === 1 ? "" : "s"}` : "Waiting";
    case "waits":
      return "Waits for you";
    case "done":
      return "Done";
    case "failed":
      return "Failed";
    case "stopped":
      return "Stopped";
  }
}

// ---------------------------------------------------------------- run steps

export type StepState = "done" | "current" | "next";
export interface RunStep {
  label: string;
  state: StepState;
}

const REVIEW_ROLE = /review/i;

/** The steps of a run for the stepper. A coding run with a plan has five steps; other runs three. */
export function runSteps(run: RunRead, agents: readonly AgentRead[]): RunStep[] {
  const ended = run.status === "completed";
  let labels: string[];
  let current: number;
  if (run.coding_mode && !run.quick_run) {
    labels = ["Plan", "Approve", "Build", "Review", "Done"];
    const reviewing = agents.some((a) => REVIEW_ROLE.test(a.role) && !AGENT_TERMINAL.includes(a.status) && a.status !== "queued" && a.status !== "idle");
    if (ended) current = 4;
    else if (run.phase === "plan_review") current = 1;
    else if (run.phase === "build") current = reviewing ? 3 : 2;
    else current = 0;
  } else {
    labels = ["Start", "Work", "Done"];
    if (ended) current = 2;
    else if (run.status === "queued") current = 0;
    else current = 1;
  }
  // A failed or cancelled run keeps its last step marked as current, so you see where it stopped.
  return labels.map((label, i) => ({
    label,
    state: i < current ? "done" : i === current ? (ended ? "done" : "current") : "next",
  }));
}

export type RunTone = "neutral" | "live" | "needs" | "done" | "fail";

/** The status pill of a run. */
export function runStatusLabel(run: RunRead, waitingCount: number): { label: string; tone: RunTone } {
  if (run.status === "completed") return { label: "Done", tone: "done" };
  if (run.status === "failed") return { label: "Failed", tone: "fail" };
  if (run.status === "cancelled") return { label: "Cancelled", tone: "neutral" };
  if (waitingCount > 0 || run.status === "awaiting_approval" || run.phase === "plan_review") return { label: "Waits for you", tone: "needs" };
  if (run.status === "queued") return { label: "Queued", tone: "neutral" };
  if (run.status === "planning" || run.phase === "planning") return { label: "Planning", tone: "neutral" };
  return { label: run.coding_mode ? "Building" : "Working", tone: "live" };
}

// ---------------------------------------------------------------- files changing

export interface DiffLine {
  kind: "add" | "del";
  text: string;
}

export interface FileChange {
  path: string;
  added: number;
  removed: number;
  edits: number;
  newFile: boolean;
  /** False for runs from before line counts existed: added and removed are unknown. */
  measured: boolean;
  /** The preview of the most recent edit. Empty for runs from before previews existed. */
  preview: DiffLine[];
  agentId: string | null;
  lastSeq: number;
}

const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

function readPreview(value: unknown): DiffLine[] {
  if (!Array.isArray(value)) return [];
  const out: DiffLine[] = [];
  for (const line of value) {
    if (line && typeof line === "object") {
      const kind = (line as Record<string, unknown>).kind;
      const text = (line as Record<string, unknown>).text;
      if ((kind === "add" || kind === "del") && typeof text === "string") out.push({ kind, text });
    }
  }
  return out;
}

/** Files that agents changed, newest first. With agentId, only that agent's files. */
export function fileChanges(events: readonly EventRead[], agentId: string | null = null): FileChange[] {
  const byPath = new Map<string, FileChange>();
  for (const e of events) {
    if (e.event_type !== "tool.started") continue;
    if (agentId && e.agent_id !== agentId) continue;
    const tool = payloadString(e, "tool_name") ?? "";
    if (!EDIT_TOOLS.has(tool)) continue;
    const change = payloadValue(e, "file_change") as Record<string, unknown> | undefined;
    const path =
      (change && typeof change.path === "string" ? change.path : null) ??
      (() => {
        const parts = summaryParts(payloadString(e, "input_summary"));
        return parts && (parts[0] === "file_path" || parts[0] === "path" || parts[0] === "notebook_path") ? parts[1] : null;
      })();
    if (!path) continue;
    const item = byPath.get(path) ?? { path, added: 0, removed: 0, edits: 0, newFile: false, measured: false, preview: [], agentId: e.agent_id, lastSeq: 0 };
    item.edits += 1;
    item.lastSeq = e.sequence_number;
    item.agentId = e.agent_id;
    if (change) {
      item.measured = true;
      item.added += typeof change.added === "number" ? change.added : 0;
      item.removed += typeof change.removed === "number" ? change.removed : 0;
      item.newFile = item.newFile || change.new_file === true;
      const preview = readPreview(change.preview);
      if (preview.length) item.preview = preview;
    } else if (tool === "Write") {
      item.newFile = true;
    }
    byPath.set(path, item);
  }
  return [...byPath.values()].sort((a, b) => b.lastSeq - a.lastSeq);
}

// ---------------------------------------------------------------- agent steps

export type StepIcon = "file" | "edit" | "term" | "search" | "web" | "msg" | "send" | "check" | "fail" | "agent" | "tool" | "start";

export interface AgentStep {
  key: string;
  seq: number;
  icon: StepIcon;
  text: string;
  /** Monospace part after the text, for a path or a command. */
  code: string | null;
  tone: "neutral" | "done" | "fail";
  /** "m:ss" from the start of the run. */
  time: string;
}

function clock(iso: string, startMs: number | null): string {
  const t = toMs(iso);
  if (t === null || startMs === null) return "";
  const s = Math.max(0, Math.round((t - startMs) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function toolStep(tool: string, summary: string | null): { icon: StepIcon; text: string; code: string | null } {
  const parts = summaryParts(summary);
  const value = parts?.[1] ?? null;
  const file = value && (parts?.[0] === "file_path" || parts?.[0] === "path") ? baseName(value) : null;
  switch (tool) {
    case "Read":
      return { icon: "file", text: "Read", code: file };
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { icon: "edit", text: "Edit", code: file };
    case "Write":
      return { icon: "edit", text: "Write", code: file };
    case "Bash":
      return { icon: "term", text: "Run", code: value ? truncate(value, 70) : null };
    case "Grep":
    case "Glob":
      return { icon: "search", text: "Search", code: value ? truncate(value, 50) : null };
    case "WebFetch":
      return { icon: "web", text: "Read a web page", code: value ? truncate(value, 50) : null };
    case "WebSearch":
      return { icon: "web", text: "Search the web", code: value ? truncate(value, 50) : null };
    case "Agent":
    case "Task":
      return { icon: "agent", text: "Start an agent", code: null };
    default:
      return { icon: "tool", text: `Use ${tool.replace(/^mcp__/, "").replace(/__/g, " ")}`, code: null };
  }
}

/** The live steps of one agent: tool calls, messages in and out, task results. Oldest first. */
export function agentSteps(events: readonly EventRead[], agentId: string, names: ReadonlyMap<string, string>, runStartIso: string | null): AgentStep[] {
  const startMs = toMs(runStartIso) ?? (events[0] ? toMs(events[0].timestamp) : null);
  const steps: AgentStep[] = [];
  const byTool = new Map<string, AgentStep>();
  for (const e of events) {
    const type = e.event_type;
    const base = { key: `s${e.sequence_number}`, seq: e.sequence_number, time: clock(e.timestamp, startMs) };
    if (type.startsWith("tool.") && e.agent_id === agentId) {
      const tool = payloadString(e, "tool_name") ?? "tool";
      if (tool.startsWith(REPORTING_TOOL)) continue;
      const useId = payloadString(e, "tool_use_id");
      if (type === "tool.started") {
        const step: AgentStep = { ...base, ...toolStep(tool, payloadString(e, "input_summary")), tone: "neutral" };
        steps.push(step);
        if (useId) byTool.set(useId, step);
      } else if (type === "tool.failed") {
        const step = useId ? byTool.get(useId) : undefined;
        if (step) step.tone = "fail";
      }
      continue;
    }
    if (type === "message.sent") {
      const receiver = payloadString(e, "receiver_agent_id");
      if (e.agent_id === agentId) {
        const to = receiver ? names.get(receiver) : null;
        steps.push({ ...base, icon: "send", text: to ? `Sent a message to ${to}` : "Wrote a note", code: null, tone: "neutral" });
      } else if (receiver === agentId) {
        const from = e.agent_id ? names.get(e.agent_id) : null;
        steps.push({ ...base, icon: "msg", text: from ? `Got a message from ${from}` : "Got a message", code: null, tone: "neutral" });
      }
      continue;
    }
    if (e.agent_id !== agentId) continue;
    if (type === "agent.started" || type === "agent.created") {
      if (!steps.some((s) => s.icon === "start")) steps.push({ ...base, icon: "start", text: "Started", code: null, tone: "neutral" });
    } else if (type === "task.completed") {
      steps.push({ ...base, icon: "check", text: "Finished its task", code: null, tone: "done" });
    } else if (type === "task.failed" || type === "agent.failed") {
      steps.push({ ...base, icon: "fail", text: type === "agent.failed" ? "Failed" : "Its task failed", code: null, tone: "fail" });
    }
  }
  return steps;
}

// ---------------------------------------------------------------- plain story (Simple view)

export type StoryTone = "plan" | "live" | "needs" | "done" | "fail";
export interface StoryLine {
  key: string;
  tone: StoryTone;
  text: string;
}

/** "cart-coder" gives "Cart coder". The root agent is "the planner". */
export function friendlyName(agent: Pick<AgentRead, "name" | "parent_agent_id">): string {
  if (!agent.parent_agent_id) return "The planner";
  const text = agent.name.replace(/[-_.]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A short story of the run in plain words, for people who do not want the details. */
export function runStory(run: RunRead, agents: readonly AgentRead[], events: readonly EventRead[], waitingCount: number): StoryLine[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const lines: StoryLine[] = [];
  let pendingStarts: string[] = [];
  const flushStarts = () => {
    if (pendingStarts.length === 0) return;
    const n = pendingStarts.length;
    lines.push({ key: `start-${lines.length}`, tone: "live", text: n === 1 ? `${pendingStarts[0]} started work.` : `${n} helpers started work.` });
    pendingStarts = [];
  };
  let started = false;
  for (const e of events) {
    const agent = e.agent_id ? byId.get(e.agent_id) : undefined;
    switch (e.event_type) {
      case "run.started":
        if (!started) lines.push({ key: "run", tone: "plan", text: "The planner is reading your task." });
        started = true;
        break;
      case "agent.created":
        if (agent?.parent_agent_id) pendingStarts.push(friendlyName(agent));
        break;
      case "task.completed":
        flushStarts();
        if (agent?.parent_agent_id) lines.push({ key: `t${e.sequence_number}`, tone: "done", text: `${friendlyName(agent)} finished its part.` });
        break;
      case "task.failed":
      case "agent.failed":
        flushStarts();
        if (agent) lines.push({ key: `f${e.sequence_number}`, tone: "fail", text: `${friendlyName(agent)} ran into a problem.` });
        break;
      default:
        break;
    }
  }
  flushStarts();
  if (!started && run.status !== "queued") lines.unshift({ key: "run", tone: "plan", text: "The planner is reading your task." });
  if (run.status === "queued") lines.push({ key: "queued", tone: "plan", text: "Your task waits for the runner to start." });
  if (run.phase === "plan_review" && run.status !== "completed") lines.push({ key: "plan", tone: "needs", text: "The plan is ready. It needs your OK before the helpers start." });
  if (waitingCount > 0) lines.push({ key: "approval", tone: "needs", text: "A helper needs your OK to run a command. Look at the bar at the top." });
  if (run.status === "completed") lines.push({ key: "done", tone: "done", text: "Done. Your answer is ready below." });
  if (run.status === "failed") lines.push({ key: "failed", tone: "fail", text: run.error_message ? `The run stopped: ${truncate(run.error_message, 120)}` : "The run stopped with an error." });
  if (run.status === "cancelled") lines.push({ key: "cancelled", tone: "fail", text: "The run was cancelled." });
  return lines.slice(-9);
}
