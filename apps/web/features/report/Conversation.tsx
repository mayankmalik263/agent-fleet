"use client";
import { CornerDownLeft, Sparkles, User } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Markdown } from "@/components/ui/Markdown";
import { useRunThread } from "@/hooks/queries";
import { useContinueRun } from "@/hooks/useContinueRun";
import { errorMessage } from "@/lib/api";
import type { RunRead } from "@/lib/types";

/** The user's message, shown like the user's side of a chat. */
export function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end" aria-label="Your request">
      <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-line-soft bg-panel-2 px-3.5 py-2.5">
        <div className="mb-1 flex items-center justify-end gap-1.5 text-[11px] text-fg-3">
          You <User aria-hidden size={12} />
        </div>
        <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed text-fg">{text}</p>
      </div>
    </div>
  );
}

/** The orchestrator's reply, shown like Claude's answer in a chat. */
export function AssistantMessage({ children, label = "Answer" }: { children: ReactNode; label?: string }) {
  return (
    <div className="flex gap-2.5" aria-label={label}>
      <div aria-hidden className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
        <Sparkles size={13} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-[11px] text-fg-3">Orchestrator</div>
        {children}
      </div>
    </div>
  );
}

/** Earlier turns of the conversation that this run continues (oldest first). */
export function EarlierTurns({ run }: { run: RunRead }) {
  const thread = useRunThread(run.id, !!run.continued_from_run_id);
  if (!run.continued_from_run_id) return null;
  const earlier = (thread.data ?? []).filter((r) => r.id !== run.id);
  if (thread.isPending) return <p className="text-[12px] text-fg-3">Loading the earlier conversation…</p>;
  return (
    <div className="flex flex-col gap-4" aria-label="Earlier conversation">
      {earlier.map((turn) => (
        <div key={turn.id} className="flex flex-col gap-4 opacity-90">
          <UserMessage text={turn.task_description} />
          <AssistantMessage label="Earlier answer">
            {turn.final_summary?.trim() ? (
              <Markdown text={turn.final_summary} className="text-[14px] text-fg" />
            ) : (
              <p className="text-[12px] text-fg-3">{turn.error_message ?? `This turn ended without an answer (${turn.status}).`}</p>
            )}
          </AssistantMessage>
        </div>
      ))}
      <hr className="border-line-soft" />
    </div>
  );
}

/** The box under a finished answer: send a follow-up message. It starts a new run in the same folder. */
export function FollowUpBox({ run }: { run: RunRead }) {
  const [text, setText] = useState("");
  const id = useId();
  const follow = useContinueRun(run.id);
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || follow.isPending) return;
    follow.mutate({ message: text.trim() });
  };
  return (
    <form onSubmit={send} className="mt-2 rounded-xl border border-line bg-panel-2/60 p-2" aria-label="Follow-up">
      <label htmlFor={id} className="sr-only">
        Ask a follow-up question
      </label>
      <textarea
        id={id}
        rows={2}
        maxLength={20000}
        className="w-full resize-y bg-transparent px-1.5 py-1 text-[13px] text-fg outline-none placeholder:text-fg-3"
        placeholder="Ask a follow-up… (for example: now write a download script for the first two datasets)"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
        }}
      />
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] text-fg-3">
          {follow.isError ? <span className="text-red">Could not send: {errorMessage(follow.error)}</span> : "Starts a new run that remembers this conversation. Ctrl+Enter sends."}
        </span>
        <button type="submit" className="af-btn af-btn-primary" disabled={!text.trim() || follow.isPending}>
          <CornerDownLeft aria-hidden size={13} /> {follow.isPending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
