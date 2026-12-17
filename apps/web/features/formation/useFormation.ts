"use client";
// Data for the live formation that is not in the run snapshot: approvals that wait, the plan's agents
// that have not started, the final answer node, and which agent the side panel follows.
import { useMemo } from "react";
import { useAppConfig, usePendingApprovals, usePlan } from "@/hooks/queries";
import { fileChanges, waitingAgentIds } from "@/lib/formation";
import type { PlannedAgent } from "@/lib/graph";
import type { AgentRead, EventRead, RunRead } from "@/lib/types";

export interface FormationData {
  waiting: ReadonlySet<string>;
  planned: PlannedAgent[];
  final: { label: string; detail: string | null } | null;
  /** The agent to show when you did not pick one: the newest working helper, else the orchestrator. */
  followId: string | null;
}

const EMPTY: ReadonlySet<string> = new Set();

export function useFormation(run: RunRead, agents: readonly AgentRead[], events: readonly EventRead[]): FormationData {
  const config = useAppConfig();
  const coding = config.data?.local_coding === true;
  const approvals = usePendingApprovals(coding);
  const hasPlan = !!run.coding_mode && !run.quick_run && run.phase !== null && run.phase !== "planning";
  const plan = usePlan(run.id, hasPlan);

  const waitingKey = useMemo(() => [...waitingAgentIds(approvals.data, run.id, agents)].sort().join(","), [approvals.data, run.id, agents]);
  const waiting = useMemo<ReadonlySet<string>>(() => (waitingKey ? new Set(waitingKey.split(",")) : EMPTY), [waitingKey]);

  const ended = run.status === "completed" || run.status === "failed" || run.status === "cancelled";
  const planned = useMemo<PlannedAgent[]>(() => {
    if (!hasPlan || ended || !plan.data) return [];
    const started = new Set(agents.map((a) => a.name));
    return plan.data.agents.filter((s) => !started.has(s.name)).map((s) => ({ name: s.name, description: s.description }));
  }, [hasPlan, ended, plan.data, agents]);

  const final = useMemo(() => {
    if (run.status !== "completed") return null;
    const files = fileChanges(events).length;
    return { label: "Final answer", detail: files ? `${files} file${files === 1 ? "" : "s"} changed` : null };
  }, [run.status, events]);

  const followId = useMemo(() => {
    const working = agents.filter((a) => a.status === "running" || a.status === "reviewing");
    const helper = [...working].reverse().find((a) => a.parent_agent_id);
    if (helper) return helper.id;
    const root = agents.find((a) => !a.parent_agent_id);
    return root?.id ?? agents[0]?.id ?? null;
  }, [agents]);

  return { waiting, planned, final, followId };
}
