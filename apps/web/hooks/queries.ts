// React Query hooks for the Agent Fleet API.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { RunListParams } from "@/lib/types";

export const queryKeys = {
  overview: ["overview"] as const,
  runs: (params: RunListParams = {}) => ["runs", params] as const,
  runsAll: ["runs"] as const,
  snapshot: (runId: string) => ["snapshot", runId] as const,
  systemStatus: ["system-status"] as const,
  agent: (agentId: string) => ["agent", agentId] as const,
  agentsAll: ["agent"] as const,
  messages: (runId: string) => ["messages", runId] as const,
  approvals: (runId: string) => ["approvals", runId] as const,
  files: (runId: string) => ["files", runId] as const,
  location: (runId: string) => ["location", runId] as const,
  thread: (runId: string) => ["thread", runId] as const,
  config: ["config"] as const,
  plan: (runId: string) => ["plan", runId] as const,
  pendingApprovals: ["approvals-pending"] as const,
  recentFolders: ["recent-folders"] as const,
};

export function useOverview() {
  return useQuery({ queryKey: queryKeys.overview, queryFn: api.overview, refetchInterval: 15_000 });
}

export function useRuns(params: RunListParams = {}) {
  return useQuery({ queryKey: queryKeys.runs(params), queryFn: () => api.listRuns(params), refetchInterval: 10_000 });
}

export function useSnapshot(runId: string | null) {
  return useQuery({
    queryKey: queryKeys.snapshot(runId ?? ""),
    queryFn: () => api.snapshot(runId as string),
    enabled: !!runId,
    placeholderData: undefined,
  });
}

/** Files of a run. While the run works, the list refreshes every 5 seconds. */
export function useRunFiles(runId: string, live: boolean) {
  return useQuery({ queryKey: queryKeys.files(runId), queryFn: () => api.runFiles(runId), refetchInterval: live ? 5_000 : false });
}

/** Where the run's files are: folder, Git branch and briefs folder. */
export function useRunLocation(runId: string, live: boolean) {
  return useQuery({ queryKey: queryKeys.location(runId), queryFn: () => api.runLocation(runId), refetchInterval: live ? 10_000 : false });
}

/** The conversation of a run (earlier runs first). Only runs that continue another run have one. */
export function useRunThread(runId: string, enabled: boolean) {
  return useQuery({ queryKey: queryKeys.thread(runId), queryFn: () => api.runThread(runId), enabled });
}

/** Settings from the API (local coding mode on or off, default model, limits). */
export function useAppConfig() {
  return useQuery({ queryKey: queryKeys.config, queryFn: api.config, staleTime: 60_000 });
}

/** The plan of a coding run (agents, briefs, steps). */
export function usePlan(runId: string, enabled: boolean) {
  return useQuery({ queryKey: queryKeys.plan(runId), queryFn: () => api.plan(runId), enabled });
}

/** Command approvals that wait for the user, for all runs. Polls every 2 seconds. */
export function usePendingApprovals(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.pendingApprovals,
    queryFn: api.pendingApprovals,
    enabled,
    refetchInterval: enabled ? 2_000 : false,
  });
}

export function useSystemStatus(options: { enabled?: boolean; refetchInterval?: number | false } = {}) {
  return useQuery({
    queryKey: queryKeys.systemStatus,
    queryFn: () => api.systemStatus(false),
    enabled: options.enabled ?? true,
    refetchInterval: options.refetchInterval ?? 20_000,
  });
}

export function useAgentDetails(agentId: string | null) {
  return useQuery({
    queryKey: queryKeys.agent(agentId ?? ""),
    queryFn: () => api.agentDetails(agentId as string),
    enabled: !!agentId,
  });
}

export function useRunMessages(runId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.messages(runId ?? ""),
    queryFn: () => api.runMessages(runId as string, { limit: 500 }),
    enabled: !!runId && enabled,
  });
}
