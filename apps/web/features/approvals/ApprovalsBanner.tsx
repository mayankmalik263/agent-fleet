"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { queryKeys, useAppConfig, usePendingApprovals } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import type { ApprovalRead } from "@/lib/types";

/** The text of the command or tool use that waits for approval. */
export function approvalCommand(approval: ApprovalRead): string {
  const input = approval.tool_input_json ?? {};
  if (typeof input.command === "string") return input.command;
  if (typeof input.file_path === "string") return `${approval.tool_name ?? "Tool"} ${input.file_path}`;
  return approval.description;
}

/** "in 42 min", "in 30 s" or "now". */
export function timeLeft(expiresAt: string | null | undefined, now: number): string | null {
  if (!expiresAt) return null;
  const seconds = Math.round((Date.parse(expiresAt) - now) / 1000);
  if (!Number.isFinite(seconds)) return null;
  if (seconds <= 0) return "now";
  if (seconds < 90) return `in ${seconds} s`;
  return `in ${Math.round(seconds / 60)} min`;
}

const BASE_TITLE = "Agent Fleet";

/** Flash the tab title while approvals wait, and show a browser notification for each new one. */
function useAttention(approvals: ApprovalRead[]) {
  const seen = useRef(new Set<string>());
  const count = approvals.length;

  useEffect(() => {
    if (typeof window === "undefined") return;
    for (const approval of approvals) {
      if (seen.current.has(approval.id)) continue;
      seen.current.add(approval.id);
      if ("Notification" in window && Notification.permission === "granted") {
        const note = new Notification("Agent Fleet needs your approval", {
          body: `${approval.agent_name ?? "An agent"} wants to run: ${approvalCommand(approval).slice(0, 140)}`,
          tag: `af-approval-${approval.id}`,
        });
        note.onclick = () => window.focus();
      }
    }
  }, [approvals]);

  useEffect(() => {
    if (count === 0) {
      document.title = BASE_TITLE;
      return;
    }
    let on = false;
    const timer = setInterval(() => {
      on = !on;
      document.title = on ? `(${count}) Approval needed` : BASE_TITLE;
    }, 1000);
    return () => {
      clearInterval(timer);
      document.title = BASE_TITLE;
    };
  }, [count]);
}

/**
 * Command approvals of coding runs, shown at the top of every page. A run waits until you answer;
 * after the time shown, the request is denied.
 */
export function ApprovalsBanner() {
  const config = useAppConfig();
  const enabled = config.data?.local_coding === true;
  const pending = usePendingApprovals(enabled);
  const approvals = pending.data ?? [];
  useAttention(approvals);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!approvals.length) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [approvals.length]);

  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );

  if (!enabled || approvals.length === 0) return null;
  return (
    <section
      aria-label="Approvals"
      role="region"
      className="border-b border-orange/50 bg-orange/10 px-4 py-2"
      data-testid="approvals-banner"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-fg">
          <ShieldAlert aria-hidden size={15} className="text-orange" />
          {approvals.length === 1 ? "1 command waits for your approval" : `${approvals.length} commands wait for your approval`}
        </h2>
        {permission === "default" ? (
          <button
            type="button"
            className="af-btn"
            onClick={() => void Notification.requestPermission().then(setPermission)}
          >
            <Bell aria-hidden size={13} /> Turn on notifications
          </button>
        ) : null}
      </div>
      <ul className="mt-2 flex flex-col gap-2">
        {approvals.map((approval) => (
          <ApprovalItem key={approval.id} approval={approval} now={now} />
        ))}
      </ul>
    </section>
  );
}

function ApprovalItem({ approval, now }: { approval: ApprovalRead; now: number }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (approve: boolean) => api.decideApproval(approval.id, approve, note.trim() || undefined),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.pendingApprovals });
      void queryClient.invalidateQueries({ queryKey: queryKeys.snapshot(approval.run_id) });
    },
  });
  const left = timeLeft(approval.expires_at, now);
  return (
    <li className="rounded-md border border-line-soft bg-panel px-3 py-2 text-[12px]" data-testid="approval-item">
      <div className="flex flex-wrap items-center gap-x-2 text-fg-2">
        <span className="font-medium text-fg">{approval.agent_name ?? "orchestrator"}</span>
        <span>wants to run</span>
        <Link className="underline decoration-line hover:text-fg" href={`/?run=${encodeURIComponent(approval.run_id)}`}>
          (open the run)
        </Link>
        {left ? <span className="ml-auto text-fg-3">Denied {left} if you do not answer</span> : null}
      </div>
      <pre className="af-mono mt-1 overflow-x-auto rounded bg-panel-2 px-2 py-1 whitespace-pre-wrap text-fg">
        {approvalCommand(approval)}
      </pre>
      {approval.reason ? <p className="mt-1 text-fg-2">Why it asks: {approval.reason}</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          className="af-input min-w-48 flex-1"
          aria-label="Note for the agent (optional)"
          placeholder="Note for the agent (optional)"
          value={note}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
        />
        <button type="button" className="af-btn af-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate(true)}>
          Allow
        </button>
        <button type="button" className="af-btn" disabled={decide.isPending} onClick={() => decide.mutate(false)}>
          Deny
        </button>
      </div>
      {decide.error ? (
        <p role="alert" className="mt-1 text-red">
          {errorMessage(decide.error)}
        </p>
      ) : null}
    </li>
  );
}
