"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { BrandMark } from "@/components/workbench/BrandMark";
import { queryKeys } from "@/hooks/queries";
import { useAccountList } from "@/hooks/workbench";
import { api, errorMessage } from "@/lib/api";
import type { ApprovalRead } from "@/lib/types";
import { fullest } from "@/lib/workbench";

export const isAccountQuestion = (approval: ApprovalRead) => approval.action_type === "switch_account";

interface Other {
  id: string;
  label: string;
  engine: string;
}

/** An account of a run has no room left. The run waits until the user chooses who goes on. */
export function AccountQuestion({ approval }: { approval: ApprovalRead }) {
  const client = useQueryClient();
  const accounts = useAccountList();
  const input = approval.tool_input_json ?? {};
  const others = Array.isArray(input.others) ? (input.others as Other[]) : [];
  const own = typeof input.account_id === "string" ? input.account_id : null;
  const settled = () => {
    void client.invalidateQueries({ queryKey: queryKeys.pendingApprovals });
    void client.invalidateQueries({ queryKey: queryKeys.snapshot(approval.run_id) });
  };
  const go = useMutation({ mutationFn: (id: string) => api.switchAccount(approval.id, { account_id: id, model: "" }), onSettled: settled });
  const stop = useMutation({ mutationFn: () => api.decideApproval(approval.id, false), onSettled: settled });
  const busy = go.isPending || stop.isPending;
  return (
    <li className="rounded-2xl bg-in px-4 py-3 text-[13px]" data-testid="account-question">
      <p className="text-[14px] font-medium">{approval.description}</p>
      <p className="mt-0.5 text-fg-3">
        {approval.agent_name ?? "The run"} waits. Nothing moves to another account until you choose.{" "}
        <Link className="underline underline-offset-4 hover:text-fg" href={`/?run=${encodeURIComponent(approval.run_id)}`}>
          Open the run
        </Link>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {others.map((o) => {
          const known = accounts.find((a) => a.id === o.id);
          const limit = known ? fullest(known) : null;
          return (
            <button key={o.id} type="button" className="af-btn" disabled={busy} onClick={() => go.mutate(o.id)}>
              <BrandMark engine={o.engine} /> {o.label}
              {limit ? <span className="text-fg-3 tabular-nums">{Math.round(limit.used_pct)}% used</span> : null}
            </button>
          );
        })}
        {own ? (
          <button type="button" className="af-btn" disabled={busy} onClick={() => go.mutate(own)}>
            Try {typeof input.label === "string" ? input.label : "the same account"} again
          </button>
        ) : null}
        <button type="button" className="af-btn af-btn-stop" disabled={busy} onClick={() => stop.mutate()}>
          End the run
        </button>
      </div>
      {go.error || stop.error ? (
        <p role="alert" className="mt-2 text-red">
          {errorMessage(go.error ?? stop.error)}
        </p>
      ) : null}
    </li>
  );
}
