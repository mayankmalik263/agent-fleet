"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Square } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { queryKeys } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import { formatCount } from "@/lib/format";
import type { RunListItem, RunStatus } from "@/lib/types";

/** Runs that still work or wait: each one gets a Stop button. */
export const ACTIVE_STATUSES: RunStatus[] = ["queued", "planning", "running", "awaiting_approval"];

const STATUS_TEXT: Partial<Record<RunStatus, string>> = {
  queued: "Waiting to start",
  planning: "Planning",
  running: "Running",
  awaiting_approval: "Waits for you",
};

/** "412k of 500k tokens", or "412k tokens" without a budget. */
export function tokenText(used: number, budget: number | null | undefined): string {
  return budget ? `${formatCount(used)} of ${formatCount(budget)} tokens` : `${formatCount(used)} tokens`;
}

/**
 * The top bar on every page while a run is active: the run, its tokens against its budget, and Stop.
 * Stop asks once, then cancels the run. The runner then stops Claude Code and every agent; files stay.
 */
export function ActiveRunBar() {
  const params = { status: ACTIVE_STATUSES, limit: 5 };
  const runs = useQuery({
    queryKey: queryKeys.runs(params),
    queryFn: () => api.listRuns(params),
    refetchInterval: 3_000,
  });
  const active = runs.data?.items ?? [];
  if (!active.length) return null;
  return (
    <div role="region" aria-label="Active runs" className="shrink-0 border-b border-line-soft bg-panel px-4 py-1.5">
      <ul className="flex flex-col gap-1">
        {active.map((run) => (
          <ActiveRun key={run.id} run={run} />
        ))}
      </ul>
    </div>
  );
}

function ActiveRun({ run }: { run: RunListItem }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const stop = useMutation({
    mutationFn: () => api.cancelRun(run.id),
    onSuccess: () => {
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.runsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.snapshot(run.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.pendingApprovals });
    },
  });
  const used = run.tokens_used ?? 0;
  const budget = run.token_budget ?? null;
  const share = budget ? Math.min(1, used / budget) : 0;
  const stopping = stop.isPending || run.cancel_requested;

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
      <span className="text-fg-3">{STATUS_TEXT[run.status] ?? run.status}</span>
      <Link href={`/?run=${encodeURIComponent(run.id)}`} className="min-w-0 max-w-[36ch] truncate font-medium text-fg hover:underline">
        {run.title}
      </Link>
      <span className="flex items-center gap-2 text-fg-2 tabular-nums">
        {budget ? (
          <span
            role="meter"
            aria-label="Tokens used of the budget"
            aria-valuemin={0}
            aria-valuemax={budget}
            aria-valuenow={Math.min(used, budget)}
            className="h-1.5 w-20 overflow-hidden rounded-full bg-panel-2"
          >
            <span
              className={`block h-full origin-left rounded-full ${share >= 0.9 ? "bg-red" : share >= 0.7 ? "bg-orange" : "bg-primary"}`}
              style={{ transform: `scaleX(${share})` }}
            />
          </span>
        ) : null}
        {tokenText(used, budget)}
      </span>
      <span className="ml-auto flex items-center gap-2">
        {stop.error ? (
          <span role="alert" className="text-red">
            {errorMessage(stop.error)}
          </span>
        ) : null}
        {confirming ? (
          <>
            <span className="text-fg">Stop this run? All agents stop now. Files already written stay.</span>
            <button type="button" className="af-btn af-btn-stop" disabled={stopping} onClick={() => stop.mutate()}>
              <Square aria-hidden size={11} fill="currentColor" /> {stop.isPending ? "Stopping…" : "Stop now"}
            </button>
            <button type="button" className="af-btn" disabled={stop.isPending} onClick={() => setConfirming(false)}>
              Keep running
            </button>
          </>
        ) : (
          <button
            type="button"
            className="af-btn af-btn-stop"
            disabled={stopping}
            aria-label={`Stop the run ${run.title}`}
            onClick={() => setConfirming(true)}
          >
            <Square aria-hidden size={11} fill="currentColor" /> {run.cancel_requested ? "Stopping…" : "Stop"}
          </button>
        )}
      </span>
    </li>
  );
}
