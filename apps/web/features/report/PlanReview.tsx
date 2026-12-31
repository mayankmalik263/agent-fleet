"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, ClipboardCopy, FileCode2, HelpCircle, Loader2, MessageSquarePlus, Save } from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/components/ui/Markdown";
import { queryKeys, usePlan } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import type { AgentSpecRead, PlanRead, RunRead } from "@/lib/types";
import { AccountSelect } from "@/components/workbench/AccountPicker";
import { useAccountList } from "@/hooks/workbench";
import type { AccountChoice } from "@/lib/workbench";

/** A step without the number that the orchestrator may have written in front of it (the list numbers it). */
export function stepText(step: string): string {
  return step.replace(/^\s*(?:step\s*)?\d+\s*[.):-]\s*/i, "");
}

/** Plain words for the phase of a coding run. */
export function phaseLabel(run: Pick<RunRead, "phase" | "status" | "quick_run">): string | null {
  if (run.quick_run) return "Quick run: one agent does the task, without a planning step";
  switch (run.phase) {
    case "planning":
      return "Planning: the orchestrator reads your project and writes the plan";
    case "plan_review":
      return run.status === "awaiting_approval" ? "Plan ready: waiting for your review" : "Plan review";
    case "build":
      return "Building: the agents work on the approved plan";
    default:
      return null;
  }
}

/** The account and model of each agent, as the user chose them. null: the plan is not open for changes. */
export interface Routing {
  value: (name: string) => AccountChoice | null;
  change: ((name: string, choice: AccountChoice) => void) | null;
}

function RouteField({ name, routing, label, commands = false }: { name: string; routing: Routing; label?: string; commands?: boolean }) {
  const accounts = useAccountList();
  const choice = routing.value(name);
  if (!accounts.length || !choice) return null;
  if (!routing.change) {
    const account = accounts.find((a) => a.id === choice.account_id);
    return account ? <span className="text-fg-3">{account.label}{choice.model ? ` · ${choice.model}` : ""}</span> : null;
  }
  const picked = accounts.find((a) => a.id === choice.account_id);
  return (
    <span className="flex flex-wrap items-center gap-2">
      {label ? <span className="text-fg-2">{label}</span> : null}
      <AccountSelect name={name} noOpus accounts={accounts} value={choice} onChange={(c) => c && routing.change?.(name, c)} />
      {commands && picked && !picked.runs_commands ? (
        <span role="status" className="basis-full text-fg-2">
          {picked.label} cannot run commands in a team run. It writes the files, but it does not run the tests.
        </span>
      ) : null}
    </span>
  );
}

function AgentCard({ runId, agent, canSave, routing }: { runId: string; agent: AgentSpecRead; canSave: boolean; routing: Routing }) {
  const [open, setOpen] = useState(false);
  const save = useMutation({ mutationFn: () => api.saveAgent(runId, agent.name) });
  const accounts = useAccountList();
  const engine = accounts.find((a) => a.id === routing.value(agent.name)?.account_id)?.engine ?? "claude";
  return (
    <li className="rounded-md border border-line-soft bg-panel-2/50 px-3 py-2 text-[12px]" data-testid="plan-agent">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-fg">{agent.name}</span>
        <span className="af-chip">{agent.base_role === "custom" ? "custom agent" : agent.base_role}</span>
        {engine === "claude" ? <span className="af-chip">{agent.model}</span> : null}
        {agent.skills.map((s) => (
          <span key={s} className="af-chip text-primary" title="Skill">
            {s}
          </span>
        ))}
      </div>
      <p className="mt-1 text-fg-2">{agent.description}</p>
      <div className="mt-2">
        <RouteField name={agent.name} routing={routing} commands={agent.base_role === "tester" || agent.base_role === "coder"} />
      </div>
      {agent.owned_files.length ? (
        <p className="mt-1 text-fg-3">
          Owns: <span className="af-mono text-fg-2">{agent.owned_files.join(", ")}</span>
        </p>
      ) : null}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <button type="button" className="af-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <ChevronRight aria-hidden size={13} className={open ? "rotate-90 transition-transform" : "transition-transform"} />
          {open ? "Hide the brief" : "Read the brief"} ({Math.round(agent.brief_markdown.length / 100) / 10}k characters)
        </button>
        {canSave && agent.base_role === "custom" ? (
          <button type="button" className="af-btn" disabled={save.isPending || save.isSuccess} onClick={() => save.mutate()}>
            {save.isSuccess ? <Check aria-hidden size={13} /> : <Save aria-hidden size={13} />}
            {save.isSuccess ? "Saved for later runs" : "Save this agent"}
          </button>
        ) : null}
        {save.error ? <span className="text-red">{errorMessage(save.error)}</span> : null}
      </div>
      {open ? (
        <div className="mt-2 max-h-[420px] overflow-y-auto rounded border border-line-soft bg-panel px-3 py-2">
          <Markdown text={agent.brief_markdown} className="text-[12px] text-fg" />
        </div>
      ) : null}
    </li>
  );
}

/** The order in which Agent Fleet starts the agents after approval (no orchestrator waits meanwhile). */
function BuildOrder({ stages, review, secondOpinion }: { stages: string[][]; review: boolean; secondOpinion: boolean }) {
  return (
    <div aria-label="Build order">
      <h4 className="af-label mb-1">Build order</h4>
      <ol className="list-decimal pl-5 text-[12px] text-fg-2">
        {stages.map((stage, i) => (
          <li key={i}>
            <span className="font-mono text-fg">{stage.join(", ")}</span>
            {stage.length > 1 ? <span className="text-fg-3"> (at the same time)</span> : null}
          </li>
        ))}
        {review ? (
          <li>
            <span className="font-mono text-fg">code-reviewer</span>
            <span className="text-fg-3"> (one fix round if it finds a real bug)</span>
          </li>
        ) : null}
        {secondOpinion ? (
          <li>
            <span className="font-mono text-fg">chatgpt-reviewer</span>
            <span className="text-fg-3"> (second opinion: sends the task and the diff to OpenAI through your Codex login)</span>
          </li>
        ) : null}
      </ol>
      <p className="mt-1 text-[12px] text-fg-3">
        Agent Fleet starts each agent itself, in this order. Each agent gets only its brief and the reports of the agents before it.
      </p>
    </div>
  );
}

function PlanDetails({ run, plan, routing }: { run: RunRead; plan: PlanRead; routing: Routing }) {
  const copy = useMutation({ mutationFn: () => api.copyBriefs(run.id) });
  return (
    <div className="flex flex-col gap-3">
      {plan.summary ? <Markdown text={plan.summary} className="text-[13px] text-fg" /> : null}
      {plan.steps.length ? (
        <ol className="list-decimal pl-5 text-[12px] text-fg-2">
          {plan.steps.map((step, i) => (
            <li key={i}>{stepText(step)}</li>
          ))}
        </ol>
      ) : null}
      {plan.questions?.length ? (
        <div role="note" aria-label="Questions for you" className="rounded-md border border-yellow/50 bg-yellow/10 px-3 py-2 text-[12px]">
          <h4 className="mb-1 flex items-center gap-1.5 font-medium text-fg">
            <HelpCircle aria-hidden size={13} className="text-yellow" /> Questions for you
          </h4>
          <ol className="list-decimal pl-5 text-fg-2">
            {plan.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
          <p className="mt-1 text-fg-3">The plan uses the simplest answer. To change it, answer with &ldquo;Ask for changes&rdquo;.</p>
        </div>
      ) : null}
      {plan.assumptions?.length ? (
        <div aria-label="Assumptions">
          <h4 className="af-label mb-1">Assumptions</h4>
          <ul className="list-disc pl-5 text-[12px] text-fg-2">
            {plan.assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {plan.stages?.length ? <BuildOrder stages={plan.stages} review={plan.review !== false} secondOpinion={plan.second_opinion === true} /> : null}
      <div>
        <h4 className="af-label mb-1.5">Agents ({plan.agents.length})</h4>
        <ul className="flex flex-col gap-2">
          {plan.agents.map((agent) => (
            <AgentCard key={agent.id} runId={run.id} agent={agent} canSave routing={routing} />
          ))}
          {plan.review !== false && routing.value("code-reviewer") ? (
            <li className="rounded-md border border-line-soft bg-panel-2/50 px-3 py-2 text-[12px]">
              <RouteField name="code-reviewer" routing={routing} label="The review at the end:" />
            </li>
          ) : null}
        </ul>
      </div>
      {plan.agents.length && run.workspace_path ? (
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <button type="button" className="af-btn" disabled={copy.isPending} onClick={() => copy.mutate()}>
            <ClipboardCopy aria-hidden size={13} /> Copy briefs into the project
          </button>
          {copy.data ? <span className="af-mono text-fg-2">Copied to {copy.data.path}</span> : null}
          {copy.error ? <span className="text-red">{errorMessage(copy.error)}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Which ChatGPT model gives the second opinion at the end of the build. */
function SecondOpinionField({ plan, value, onChange }: { plan: PlanRead; value: string | null; onChange: (model: string) => void }) {
  if (plan.second_opinion_problem) {
    return <p className="text-[12px] text-fg-3">No second opinion from ChatGPT in this run. {plan.second_opinion_problem}</p>;
  }
  if (!plan.second_opinion_models?.length) return null;
  const chosen = value ?? plan.second_opinion_model ?? "";
  return (
    <div className="flex flex-col gap-1">
      <label className="text-[12px] text-fg" htmlFor={`second-opinion-${plan.run_id}`}>
        Which ChatGPT model gives the second opinion?
      </label>
      <select
        id={`second-opinion-${plan.run_id}`}
        className="af-input max-w-xs"
        value={chosen}
        onChange={(e) => onChange(e.target.value)}
      >
        {plan.second_opinion_models.map((model) => (
          <option key={model} value={model}>
            {model === plan.second_opinion_model ? `${model} (suggested)` : model}
          </option>
        ))}
        <option value="off">No second opinion in this run</option>
      </select>
      <p className="text-[12px] text-fg-3">
        {chosen === "off"
          ? "Nothing goes to OpenAI. Only the Claude code-reviewer checks the build."
          : "At the end, your task and the code changes go to OpenAI through your Codex login. It uses your ChatGPT plan."}
      </p>
    </div>
  );
}

/** The plan of a coding run. While the plan waits for review, it has "Approve" and "Ask for changes". */
export function PlanReview({ run }: { run: RunRead }) {
  // A quick run has no plan to review; the phase label above says so.
  if (run.quick_run) return null;
  return <PlanReviewSection run={run} />;
}

function PlanReviewSection({ run }: { run: RunRead }) {
  const reviewing = run.phase === "plan_review" && run.status === "awaiting_approval";
  const plan = usePlan(run.id, run.phase !== "planning" || reviewing);
  const queryClient = useQueryClient();
  const [changes, setChanges] = useState("");
  const [asking, setAsking] = useState(false);
  // null: the user did not touch the choice, so the suggested model is used.
  const [secondModel, setSecondModel] = useState<string | null>(null);
  // Only what the user changed; the rest stays as the API suggested.
  const [routes, setRoutes] = useState<Record<string, AccountChoice>>({});
  const routing: Routing = {
    value: (name) => routes[name] ?? plan.data?.routing?.[name] ?? null,
    change: reviewing ? (name, choice) => setRoutes((r) => ({ ...r, [name]: choice })) : null,
  };
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.snapshot(run.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.plan(run.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.runsAll });
  };
  const approve = useMutation({ mutationFn: () => api.approvePlan(run.id, secondModel ?? plan.data?.second_opinion_model ?? "", routes), onSuccess: refresh });
  const revise = useMutation({
    mutationFn: () => api.revisePlan(run.id, changes.trim()),
    onSuccess: () => {
      setChanges("");
      setAsking(false);
      refresh();
    },
  });

  if (run.phase === "planning") {
    return (
      <div role="status" className="flex items-center gap-2 rounded-md border border-line-soft bg-panel-2/50 px-3 py-2 text-[12px] text-fg-2">
        <Loader2 aria-hidden size={14} className="animate-spin text-primary" />
        The orchestrator reads your project and writes the plan. You review it before any file changes.
      </div>
    );
  }

  return (
    <section
      aria-label="Plan"
      className={`rounded-md border px-3 py-3 ${reviewing ? "border-primary/50 bg-primary/5" : "border-line-soft bg-panel-2/30"}`}
      data-testid="plan-review"
    >
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-fg">
        <FileCode2 aria-hidden size={14} className="text-primary" />
        {reviewing ? "The plan is ready. Review it before the agents start." : "The approved plan"}
      </h3>
      {plan.isPending ? (
        <p className="text-[12px] text-fg-3">Loading the plan…</p>
      ) : plan.error ? (
        <p role="alert" className="text-[12px] text-red">
          {errorMessage(plan.error)}
        </p>
      ) : plan.data ? (
        reviewing ? (
          <PlanDetails run={run} plan={secondModel === "off" ? { ...plan.data, second_opinion: false } : plan.data} routing={routing} />
        ) : (
          <details>
            <summary className="cursor-pointer text-[12px] text-fg-2">
              Show the plan ({plan.data.agents.length} agents)
            </summary>
            <div className="mt-2">
              <PlanDetails run={run} plan={plan.data} routing={routing} />
            </div>
          </details>
        )
      ) : null}
      {reviewing ? (
        <div className="mt-3 flex flex-col gap-2 border-t border-line-soft pt-3">
          {plan.data ? <SecondOpinionField plan={plan.data} value={secondModel} onChange={setSecondModel} /> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="af-btn af-btn-primary"
              disabled={approve.isPending || revise.isPending}
              onClick={() => approve.mutate()}
            >
              <Check aria-hidden size={13} /> {approve.isPending ? "Starting…" : "Approve and start building"}
            </button>
            <button type="button" className="af-btn" aria-expanded={asking} onClick={() => setAsking((v) => !v)}>
              <MessageSquarePlus aria-hidden size={13} /> Ask for changes
            </button>
          </div>
          {asking ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (changes.trim()) revise.mutate();
              }}
            >
              <label className="text-[12px] text-fg" htmlFor={`changes-${run.id}`}>
                What must the orchestrator change in the plan?
              </label>
              <textarea
                id={`changes-${run.id}`}
                className="af-input resize-y"
                rows={3}
                maxLength={5000}
                value={changes}
                onChange={(e) => setChanges(e.target.value)}
                placeholder="For example: use two coders, one for the API and one for the UI."
              />
              <div>
                <button type="submit" className="af-btn af-btn-primary" disabled={!changes.trim() || revise.isPending}>
                  {revise.isPending ? "Sending…" : "Send the changes"}
                </button>
              </div>
            </form>
          ) : null}
          {approve.error || revise.error ? (
            <p role="alert" className="text-[12px] text-red">
              {errorMessage(approve.error ?? revise.error)}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
