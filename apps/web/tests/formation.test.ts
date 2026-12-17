import { describe, expect, it } from "vitest";
import {
  agentSteps,
  currentActions,
  fileChanges,
  nodeState,
  runStatusLabel,
  runSteps,
  runStory,
  toolAction,
  waitingAgentIds,
} from "@/lib/formation";
import type { ApprovalRead } from "@/lib/types";
import { agents, events, makeAgent, makeEvent, makeRun } from "./fixtures";

const edit = (seq: number, agent: string, path: string, change: Record<string, unknown> | null) =>
  makeEvent(seq, "tool.started", {
    agent_id: agent,
    payload: { tool_name: "Edit", tool_use_id: `t${seq}`, input_summary: `file_path=${path}`, ...(change ? { file_change: change } : {}) },
  });

describe("formation helpers", () => {
  it("names what an agent does now, without the Agent Fleet reporting tools", () => {
    expect(toolAction("Read", "file_path=D:\\x\\shop\\cart.py")).toBe("Reading shop/cart.py");
    expect(toolAction("Bash", "command=pytest -q")).toBe("Running pytest -q");
    expect(toolAction("Grep", "pattern=discount")).toBe("Searching for discount");
    const actions = currentActions([
      makeEvent(1, "tool.started", { agent_id: "a-res", payload: { tool_name: "Read", input_summary: "file_path=/p/a.py" } }),
      makeEvent(2, "tool.started", { agent_id: "a-res", payload: { tool_name: "mcp__agent-fleet__send_agent_message" } }),
    ]);
    expect(actions.get("a-res")).toBe("Reading p/a.py");
  });

  it("marks an agent that waits for your approval, and stops live states when the run ended", () => {
    const approvals = [{ id: "ap", run_id: "run-1", requested_by_agent_id: "a-res", status: "pending" }] as ApprovalRead[];
    const waiting = waitingAgentIds(approvals, "run-1");
    expect(nodeState(agents[1], waiting, false)).toBe("waits");
    expect(nodeState(agents[1], new Set(), false)).toBe("working");
    expect(nodeState(agents[1], new Set(), true)).toBe("stopped");
    expect(waitingAgentIds(approvals, "other-run").size).toBe(0);
    // The orchestrator's own commands come without an agent ID: match by name, else the root agent.
    const own = [{ id: "ap2", run_id: "run-1", requested_by_agent_id: null, agent_name: "research-lead", status: "pending" }] as ApprovalRead[];
    expect([...waitingAgentIds(own, "run-1", agents)]).toEqual(["a-res"]);
    const unnamed = [{ id: "ap3", run_id: "run-1", requested_by_agent_id: null, agent_name: null, status: "pending" }] as ApprovalRead[];
    expect([...waitingAgentIds(unnamed, "run-1", agents)]).toEqual(["a-orch"]);
  });

  it("collects file changes per path, newest first, also for runs without line previews", () => {
    const changes = fileChanges([
      edit(1, "a-res", "src/a.py", { path: "src/a.py", added: 2, removed: 1, new_file: false, preview: [{ kind: "add", text: "x = 1" }] }),
      edit(2, "a-rev", "src/b.py", null),
      edit(3, "a-res", "src/a.py", { path: "src/a.py", added: 1, removed: 0, new_file: false, preview: [] }),
    ]);
    expect(changes.map((c) => [c.path, c.added, c.removed, c.edits])).toEqual([
      ["src/a.py", 3, 1, 2],
      ["src/b.py", 0, 0, 1],
    ]);
    expect(changes[0].preview).toEqual([{ kind: "add", text: "x = 1" }]);
    expect(fileChanges([edit(1, "a-res", "src/a.py", null)], "a-rev")).toEqual([]);
  });

  it("lists an agent's steps with messages in and out", () => {
    const names = new Map(agents.map((a) => [a.id, a.name]));
    const steps = agentSteps(events, "a-res", names, null);
    expect(steps.map((s) => s.text)).toEqual(["Got a message from orchestrator", "Read", "Finished its task"]);
  });

  it("shows the steps of a planned coding run and of a normal run", () => {
    const coding = makeRun({ coding_mode: true, quick_run: false, phase: "plan_review", status: "awaiting_approval" });
    expect(runSteps(coding, []).map((s) => `${s.label}:${s.state}`)).toEqual(["Plan:done", "Approve:current", "Build:next", "Review:next", "Done:next"]);
    expect(runStatusLabel(coding, 0)).toEqual({ label: "Waits for you", tone: "needs" });
    const done = makeRun({ status: "completed" });
    expect(runSteps(done, []).every((s) => s.state === "done")).toBe(true);
    expect(runStatusLabel(done, 0).label).toBe("Done");
  });

  it("tells the run as a short story in plain words", () => {
    const helper = makeAgent("a-1", "cart-coder", "coder", "a-orch");
    const story = runStory(
      makeRun({ status: "completed" }),
      [agents[0], helper],
      [makeEvent(1, "run.started"), makeEvent(2, "agent.created", { agent_id: "a-1" }), makeEvent(3, "task.completed", { agent_id: "a-1" })],
      0,
    );
    expect(story.map((l) => l.text)).toEqual([
      "The planner is reading your task.",
      "Cart coder started work.",
      "Cart coder finished its part.",
      "Done. Your answer is ready below.",
    ]);
  });
});
