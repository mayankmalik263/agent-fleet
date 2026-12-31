"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Code2, Gauge, Globe } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Modal } from "@/components/ui/Modal";
import { queryKeys, useAppConfig, useSystemStatus } from "@/hooks/queries";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatCount } from "@/lib/format";
import type { CodingSize, FolderCheck, ModelAlias, PermissionPolicy, RunCreate, RunRead } from "@/lib/types";
import { AccountSelect } from "@/components/workbench/AccountPicker";
import { useAccounts } from "@/hooks/workbench";
import type { AccountChoice } from "@/lib/workbench";
import { FolderField } from "./FolderField";
import { RuntimeAvailability, runtimeProblems } from "./RuntimeAvailability";

/** Ready-made task texts for common jobs. The [part in brackets] is selected so the user can type over it. */
export const STARTERS: { label: string; text: string }[] = [
  {
    label: "Find a dataset",
    text:
      "Find public datasets for [your topic]. For each dataset give the link, size, format, licence and how to get access " +
      "(open, login or data use agreement). Download small open files into the run folder.",
  },
  {
    label: "Find GitHub repositories",
    text:
      "Find well-maintained GitHub repositories for [what you want to build]. For each one give the link, stars, last " +
      "update, licence and one line on what it does. Put the best three first.",
  },
  {
    label: "Research a topic",
    text:
      "Research [your topic]. Give a short, clear answer first, then the key facts with sources (links). " +
      "Say what is uncertain.",
  },
  {
    label: "Compare tools",
    text:
      "Compare [tool A], [tool B] and [tool C] for [your use case]. Give a table with price, main features, limits and " +
      "links, then a recommendation.",
  },
  {
    label: "Collect posts from the web",
    text:
      "Collect recent public posts and discussions about [your topic] from Reddit, X, YouTube and news sites. " +
      "Give each with its link, date and a one-line summary, then the main themes.",
  },
];

/** Ready-made task texts for coding runs. */
export const CODING_STARTERS: { label: string; text: string }[] = [
  {
    label: "Build a feature",
    text:
      "Add [the feature] to this project. Follow the existing code style, add tests for the new code and make sure all " +
      "tests pass.",
  },
  {
    label: "Fix a bug",
    text: "Fix this bug: [what goes wrong and how to see it]. Find the cause, fix it, and add a test that fails before the fix.",
  },
  {
    label: "Build a new app",
    text:
      "Build [the app] in this folder with [your stack]. It must [main features]. Make the UI clean and easy to use, add " +
      "tests, and explain how to run it.",
  },
  {
    label: "Improve the UI",
    text: "Improve the design of [the page or screen]. Keep what works. Make it clear, consistent and responsive.",
  },
];

/** The share of the 5-hour Claude limit that the optional usage limit allows. */
export const USAGE_LIMIT_PCT = 10;

interface NewRunModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (run: RunRead) => void;
  /** Text and folder from the home page. */
  initial?: { description: string; folder: string };
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-[12px] font-medium text-fg">
        {label}
      </label>
      {children}
      {hint ? <div className="text-[11px] text-fg-3">{hint}</div> : null}
    </div>
  );
}

const CODING_SIZES: { value: CodingSize; label: string; text: string }[] = [
  { value: "auto", label: "Decide for me", text: "Quick for a short, clear change; a plan for bigger work." },
  { value: "quick", label: "Quick", text: "One Sonnet agent does it now. No plan to review. Uses the least of your limit." },
  { value: "plan", label: "Plan first", text: "Opus reads the project and plans a team. You review the plan first." },
];

function NewRunForm({ onClose, onCreated, initial }: Omit<NewRunModalProps, "open">) {
  const ids = { title: useId(), desc: useId(), path: useId(), model: useId(), policy: useId(), max: useId(), confirm: useId(), web: useId(), limit: useId(), coding: useId() };
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [workspacePath, setWorkspacePath] = useState(initial?.folder ?? "");
  const config = useAppConfig();
  const localCoding = config.data?.local_coding === true;
  // Text from the home page with a folder is a job for that project.
  const [codingMode, setCodingMode] = useState(!!initial?.folder);
  const [codingSize, setCodingSize] = useState<CodingSize>("auto");
  const [folderCheck, setFolderCheck] = useState<FolderCheck | null>(null);
  const onFolderCheck = useCallback((check: FolderCheck | null) => setFolderCheck(check), []);
  // null: not chosen by the user yet, so the API's defaults apply when they arrive.
  const [pickedModel, setModel] = useState<ModelAlias | null>(null);
  const [pickedMaxAgents, setMaxAgents] = useState<number | null>(null);
  const model: ModelAlias = pickedModel ?? config.data?.default_orchestrator_model ?? "sonnet";
  const maxAgents = pickedMaxAgents ?? config.data?.max_concurrent_agents ?? 4;
  const [policy, setPolicy] = useState<PermissionPolicy>("workspace_edit");
  const [confirmEdit, setConfirmEdit] = useState(false);
  const [webAccess, setWebAccess] = useState(true);
  // Optional and off by default: people who need the work done can let a run use as much as it needs.
  const [usageLimit, setUsageLimit] = useState(false);
  // The user sets a token budget for every run (no default): the run stops when its agents reach it.
  const [tokenBudget, setTokenBudget] = useState<number | null>(null);
  const [customBudget, setCustomBudget] = useState("");
  // After a starting point fills the task, focus it and select the [placeholder] so the user can type over it.
  const selectAfterFill = useRef<[number, number] | null>(null);
  useEffect(() => {
    const range = selectAfterFill.current;
    if (!range) return;
    selectAfterFill.current = null;
    const box = document.getElementById(ids.desc) as HTMLTextAreaElement | null;
    box?.focus();
    box?.setSelectionRange(range[0], range[1]);
  }, [description, ids.desc]);
  const queryClient = useQueryClient();
  // Fetch a fresh runtime status each time the modal opens.
  const system = useSystemStatus({ refetchInterval: false });
  const runtime = runtimeProblems(system.data);

  const mutation = useMutation({
    mutationFn: (body: RunCreate) => api.createRun(body),
    onSuccess: (run) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.runsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.overview });
      onCreated(run);
    },
  });

  const coding = localCoding && codingMode;
  // One agent does a quick job, so any account can do it. A plan needs Claude.
  const known = useAccounts().data;
  const [account, setAccount] = useState<AccountChoice | null>(null);
  const anyTool = coding && codingSize === "quick";
  const accounts = (known?.accounts ?? []).filter((a) => a.can_plan || anyTool);
  const picked = accounts.find((a) => a.id === account?.account_id);
  const usual = accounts.find((a) => a.id === known?.roles[anyTool ? "builder" : "planner"]?.account_id);
  const otherTool = picked !== undefined && !picked.can_plan;
  const workspaceEdit = coding || policy === "workspace_edit";
  // Without a path the run edits only its own empty folder, so no confirmation is needed.
  const ownFolder = workspaceEdit && workspacePath.trim() !== "";
  const missing: string[] = [];
  if (!description.trim()) missing.push("Enter a task description.");
  if (coding && !workspacePath.trim()) missing.push("Enter the project folder for the coding run.");
  if (workspacePath.trim() && folderCheck && !folderCheck.ok) missing.push("Pick a folder that Agent Fleet can access.");
  if (ownFolder && !confirmEdit) missing.push("Confirm that agents may edit files in your folder.");
  if (!Number.isInteger(maxAgents) || maxAgents < 1 || maxAgents > 20) missing.push("Max concurrent agents must be 1 to 20.");
  if (tokenBudget === null) missing.push("Pick a token budget.");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (missing.length) return;
    mutation.mutate({
      title: title.trim() || null,
      task_description: description.trim(),
      execution_provider: "claude_code_local",
      workspace_path: workspacePath.trim() || null,
      // Coding runs without a picked model: the API uses Sonnet for quick runs and the default for planned runs.
      orchestrator_model: otherTool ? account?.model || null : coding && pickedModel === null ? null : model,
      ...(picked ? { account_id: picked.id } : {}),
      permission_policy: coding ? "workspace_edit" : policy,
      max_concurrent_agents: maxAgents,
      confirm_workspace_edit: ownFolder && confirmEdit,
      web_access: webAccess,
      usage_limit_pct: usageLimit ? USAGE_LIMIT_PCT : null,
      token_budget: tokenBudget,
      coding_mode: coding,
      ...(coding ? { coding_size: codingSize } : {}),
    });
  };

  const apiError = mutation.error;
  const fieldErrors = apiError instanceof ApiError ? apiError.fieldErrors : [];
  const queueOnly = !system.isPending && !runtime.ready;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label="New run" noValidate>
      <Field label="Run title" htmlFor={ids.title} hint="Optional. The first line of the task is used when empty.">
        <input id={ids.title} data-autofocus className="af-input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {localCoding ? (
        <label htmlFor={ids.coding} className="flex items-start gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-[12px]">
          <input
            id={ids.coding}
            type="checkbox"
            className="mt-0.5"
            checked={codingMode}
            onChange={(e) => {
              setCodingMode(e.target.checked);
              setConfirmEdit(false);
            }}
          />
          <span>
            <span className="flex items-center gap-1.5 font-medium text-fg">
              <Code2 aria-hidden size={13} className="text-primary" /> Coding mode (write code in my project folder)
            </span>
            <span className="block text-fg-2">
              Agents change files in your project on a new Git branch. Commands that change Git, delete files or send
              data wait for your approval.
            </span>
          </span>
        </label>
      ) : null}
      {coding ? (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-[12px] font-medium text-fg">How big is the job?</legend>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {CODING_SIZES.map((size) => (
              <label
                key={size.value}
                className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-[12px] ${
                  codingSize === size.value ? "border-primary/60 bg-primary/10" : "border-line-soft bg-panel-2/50"
                }`}
              >
                <input
                  type="radio"
                  name="coding-size"
                  className="mt-0.5"
                  value={size.value}
                  checked={codingSize === size.value}
                  onChange={() => setCodingSize(size.value)}
                />
                <span>
                  <span className="block font-medium text-fg">{size.label}</span>
                  <span className="block text-fg-2">{size.text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div role="group" aria-label="Starting points" className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-fg-3">Start from:</span>
        {(coding ? CODING_STARTERS : STARTERS).map((s) => (
          <button
            key={s.label}
            type="button"
            className="af-chip"
            title={s.text}
            onClick={() => {
              const at = s.text.indexOf("[");
              selectAfterFill.current = at >= 0 ? [at, s.text.indexOf("]", at) + 1] : [s.text.length, s.text.length];
              setDescription(s.text);
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      <Field label="Task description" htmlFor={ids.desc}>
        <textarea
          id={ids.desc}
          required
          rows={5}
          maxLength={20000}
          className="af-input resize-y"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe the goal for the orchestrator, or pick a starting point above."
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-fg">{anyTool ? "Account" : "Account of the planner"}</span>
          {accounts.length ? (
            <AccountSelect
              name="this run"
              accounts={accounts}
              value={picked ? account : null}
              autoEngine={usual?.engine}
              auto={usual ? `Automatic (${usual.label})` : "Automatic"}
              onChange={setAccount}
            />
          ) : (
            <span className="text-[12px] text-fg-2">The Claude sign-in of this computer</span>
          )}
          <span className="text-[11px] text-fg-3">
            {anyTool ? "One agent does the job with this account." : "You choose the accounts of the other agents when you check the plan."}
          </span>
        </div>
        <Field
          label="Model (orchestrator)"
          htmlFor={ids.model}
          hint={coding && pickedModel === null ? "Quick runs use Sonnet unless you pick a model here." : undefined}
        >
          <select id={ids.model} className="af-input" disabled={otherTool} value={model} onChange={(e) => setModel(e.target.value as ModelAlias)}>
            <option value="opus">Opus (plans best, uses more of your limit)</option>
            <option value="sonnet">Sonnet</option>
            <option value="haiku">Haiku</option>
          </select>
        </Field>
        <Field label="Permission policy" htmlFor={ids.policy}>
          <select
            id={ids.policy}
            className="af-input"
            disabled={coding}
            value={coding ? "workspace_edit" : policy}
            onChange={(e) => {
              setPolicy(e.target.value as PermissionPolicy);
              setConfirmEdit(false);
            }}
          >
            <option value="workspace_edit">Workspace edit (default)</option>
            <option value="read_only">Read-only</option>
          </select>
        </Field>
        <Field label="Max concurrent agents" htmlFor={ids.max}>
          <input
            id={ids.max}
            type="number"
            min={1}
            max={20}
            className="af-input"
            value={Number.isFinite(maxAgents) ? maxAgents : ""}
            onChange={(e) => setMaxAgents(e.target.valueAsNumber)}
          />
        </Field>
      </div>
      <Field
        label={coding ? "Project folder" : "Workspace path (optional)"}
        htmlFor={ids.path}
        hint={
          coding
            ? "Type the full path of your project. Agents read and change files only inside this folder."
            : "Agents work inside this folder. Leave it empty to give the run its own new folder."
        }
      >
        <FolderField
          id={ids.path}
          value={workspacePath}
          showGit={coding}
          onCheck={onFolderCheck}
          onChange={(path) => {
            setWorkspacePath(path);
            setConfirmEdit(false);
          }}
        />
      </Field>

      <label htmlFor={ids.web} className="flex items-start gap-2 rounded-md border border-line-soft bg-panel-2/50 px-3 py-2 text-[12px]">
        <input id={ids.web} type="checkbox" className="mt-0.5" checked={webAccess} onChange={(e) => setWebAccess(e.target.checked)} />
        <span>
          <span className="flex items-center gap-1.5 font-medium text-fg">
            <Globe aria-hidden size={13} className="text-blue" /> Web access (search, web pages and Scrapling scraping)
          </span>
          <span className="block text-fg-2">
            Agents search the internet, open web pages and scrape sites that need a browser (social media, JavaScript pages). Local and private network addresses stay blocked.
            {workspacePath.trim() ? " Turn it off for private code: a web request could carry workspace content." : ""}
          </span>
        </span>
      </label>

      <label htmlFor={ids.limit} className="flex items-start gap-2 rounded-md border border-line-soft bg-panel-2/50 px-3 py-2 text-[12px]">
        <input id={ids.limit} type="checkbox" className="mt-0.5" checked={usageLimit} onChange={(e) => setUsageLimit(e.target.checked)} />
        <span>
          <span className="flex items-center gap-1.5 font-medium text-fg">
            <Gauge aria-hidden size={13} className="text-primary" /> Limit Claude usage ({USAGE_LIMIT_PCT}% of my 5-hour limit)
          </span>
          <span className="block text-fg-2">
            {usageLimit
              ? `On: the run stops when it has used about ${USAGE_LIMIT_PCT}% of your 5-hour Claude limit. You can retry it without the limit.`
              : "Off: the run can use as much of your Claude limit as it needs to finish."}
          </span>
        </span>
      </label>

      <TokenBudgetField
        value={tokenBudget}
        custom={customBudget}
        onPick={(value) => {
          setTokenBudget(value);
          setCustomBudget("");
        }}
        onCustom={(text) => {
          setCustomBudget(text);
          setTokenBudget(parseBudget(text));
        }}
      />

      {workspaceEdit && !ownFolder ? (
        <p className="text-[11px] text-fg-3">Agents may create and edit files in the run&apos;s own new folder (for example downloaded data or code).</p>
      ) : null}

      {ownFolder ? (
        <div role="alert" className="rounded-md border border-orange/50 bg-orange/10 px-3 py-2 text-[12px]">
          <p className="flex items-center gap-2 font-medium text-fg">
            <AlertTriangle aria-hidden size={14} className="text-orange" />
            Workspace edit lets agents change files in the workspace path.
          </p>
          {coding ? (
            <p className="mt-1 text-fg-2">
              Agents install packages and run builds and tests without asking. Tests run the project&apos;s own code on your
              computer, so use coding mode only for projects you trust. Git changes, deletes and data uploads wait for your
              approval. git push is never allowed.
            </p>
          ) : (
            <p className="mt-1 text-fg-2">Claude Code runs with accept-edits mode and a command allowlist. Destructive commands are denied. Review changes with version control.</p>
          )}
          <label htmlFor={ids.confirm} className="mt-2 flex items-center gap-2 text-fg">
            <input id={ids.confirm} type="checkbox" checked={confirmEdit} onChange={(e) => setConfirmEdit(e.target.checked)} />
            I allow agents to edit files in this workspace.
          </label>
        </div>
      ) : null}

      <RuntimeAvailability status={system.data} loading={system.isPending} error={system.error} />

      {apiError ? (
        <div role="alert" className="rounded-md border border-red/50 bg-red/10 px-3 py-2 text-[12px] text-fg" data-testid="run-error">
          <p className="font-medium">{errorMessage(apiError)}</p>
          {fieldErrors.length ? (
            <ul className="mt-1 list-disc pl-5 text-fg-2">
              {fieldErrors.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {missing.length && (description || ownFolder) ? (
        <ul className="text-[11px] text-fg-3" aria-live="polite">
          {missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button type="button" className="af-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="af-btn af-btn-primary" disabled={missing.length > 0 || mutation.isPending}>
          {mutation.isPending ? "Creating…" : queueOnly ? "Queue run" : "Start run"}
        </button>
      </div>
    </form>
  );
}

/** Modal form for POST /api/v1/runs. */
export function NewRunModal({ open, onClose, onCreated, initial }: NewRunModalProps) {
  return (
    <Modal open={open} onClose={onClose} title="New Run" description="Queue a run for the local runner. The orchestrator plans and delegates the work." width={640}>
      {open ? <NewRunForm onClose={onClose} onCreated={onCreated} initial={initial} /> : null}
    </Modal>
  );
}

const BUDGET_CHOICES = [50_000, 100_000, 200_000, 500_000];
const MIN_BUDGET = 1_000;
const MAX_BUDGET = 100_000_000;

/** "150k", "1.5m" or "150000" as tokens; null when it is not a number in the allowed range. */
export function parseBudget(text: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*([km]?)\s*$/i.exec(text);
  if (!match) return null;
  const unit = match[2].toLowerCase() === "m" ? 1_000_000 : match[2].toLowerCase() === "k" ? 1_000 : 1;
  const value = Math.round(Number(match[1].replace(",", ".")) * unit);
  return value >= MIN_BUDGET && value <= MAX_BUDGET ? value : null;
}

function TokenBudgetField({
  value,
  custom,
  onPick,
  onCustom,
}: {
  value: number | null;
  custom: string;
  onPick: (value: number) => void;
  onCustom: (text: string) => void;
}) {
  const id = useId();
  const customBad = custom.trim() !== "" && value === null;
  return (
    <fieldset className="rounded-md border border-line-soft bg-panel-2/50 px-3 py-2 text-[12px]">
      <legend className="flex items-center gap-1.5 px-1 font-medium text-fg">
        <Gauge aria-hidden size={13} className="text-primary" /> Token budget (required)
      </legend>
      <p className="text-fg-2">
        The run stops when all its agents together have used this many tokens. Tokens count everything the models read
        and write, so a website run needs about 100k-200k.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Token budget choices">
        {BUDGET_CHOICES.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={value === choice && custom === ""}
            className={`af-btn ${value === choice && custom === "" ? "af-btn-primary" : ""}`}
            onClick={() => onPick(choice)}
          >
            {formatCount(choice)}
          </button>
        ))}
        <label htmlFor={id} className="ml-1 text-fg-2">
          Other
        </label>
        <input
          id={id}
          className="af-input w-28"
          inputMode="numeric"
          placeholder="for example 150k"
          value={custom}
          aria-invalid={customBad}
          aria-describedby={customBad ? `${id}-error` : undefined}
          onChange={(e) => onCustom(e.target.value)}
        />
      </div>
      {customBad ? (
        <p id={`${id}-error`} className="mt-1 text-red">
          Enter 1k to 100m tokens, for example 150k.
        </p>
      ) : null}
    </fieldset>
  );
}
