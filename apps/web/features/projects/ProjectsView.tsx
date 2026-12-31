"use client";
import { Check, CircleHelp, FolderClosed, Play, Plus, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { AccountSelect, firstAccount } from "@/components/workbench/AccountPicker";
import { Card, Loading, Problem, WorkPage } from "@/components/workbench/Page";
import { FolderDialog } from "@/components/workbench/PromptBox";
import { useAccountList, useChange, useClock, useProject, useProjects } from "@/hooks/workbench";
import { ago, wb, type AccountChoice, type ProjectDetail, type WorkflowRead } from "@/lib/workbench";

/** `/projects` lists the projects. `/projects?folder=<path>` shows one: its check, its pace and its workflows. */
export function ProjectsView() {
  const folder = useSearchParams().get("folder");
  return folder ? <Project key={folder} folder={folder} /> : <ProjectList />;
}

function ProjectList() {
  const projects = useProjects();
  const router = useRouter();
  const now = useClock();
  const [adding, setAdding] = useState(false);
  const add = useChange(wb.addProject, (p) => router.push(`/projects?folder=${encodeURIComponent(p.folder)}`));
  const hide = useChange(wb.hideProject);
  return (
    <WorkPage
      title="Projects."
      soft="How ready is each one for agents?"
      text="A project is a folder. Agent Fleet checks it against the open standard of OpenFactory, and gives it roles and workflows. The check only reads."
      actions={
        <button type="button" className="af-btn af-btn-primary" onClick={() => setAdding(true)}>
          <Plus aria-hidden size={14} /> Add a project
        </button>
      }
    >
      <Problem error={projects.error ?? add.error ?? hide.error} />
      {projects.isPending ? <Loading /> : null}
      {projects.data?.length ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {projects.data.map((p) => (
            <li key={p.folder} className="af-card relative p-5">
              <Link href={`/projects?folder=${encodeURIComponent(p.folder)}`} className="block after:absolute after:inset-0 after:rounded-[20px]">
                <span className="flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
                  <FolderClosed aria-hidden size={18} className="text-yellow" /> {p.name}
                </span>
                <span className="af-mono mt-1 block truncate text-fg-3">{p.folder}</span>
              </Link>
              <p className="mt-3 flex items-center text-[13px] text-fg-3">
                {p.chats} {p.chats === 1 ? "chat" : "chats"}, {p.runs} team {p.runs === 1 ? "run" : "runs"}
                {p.last_at ? `, ${ago(p.last_at, now)}` : ""}
                <button type="button" className="af-icon-btn relative z-10 ml-auto" aria-label={`Take ${p.name} off the list`} title="Take it off the list. The folder stays." onClick={() => hide.mutate(p.folder)}>
                  <X aria-hidden size={14} />
                </button>
              </p>
            </li>
          ))}
        </ul>
      ) : projects.data ? (
        <p className="py-10 text-center text-fg-3">No project yet. Add a folder.</p>
      ) : null}
      <FolderDialog open={adding} folder="" onClose={() => setAdding(false)} onFolder={(f) => f && add.mutate(f)} />
    </WorkPage>
  );
}

const STATIONS = ["find", "build", "check", "ship"];

function Project({ folder }: { folder: string }) {
  const project = useProject(folder);
  const again = useChange(() => wb.project(folder, true));
  const [flow, setFlow] = useState<WorkflowRead | null>(null);
  const p = project.data;
  const add = useChange(() => wb.addProject(folder));
  if (project.error)
    return (
      <div className="flex flex-col items-start gap-3 p-8">
        <Problem error={add.error ?? project.error} />
        <p className="af-mono text-fg-3">{folder}</p>
        <button type="button" className="af-btn af-btn-primary" disabled={add.isPending} onClick={() => add.mutate(undefined)}>
          Add this folder
        </button>
      </div>
    );
  if (!p) return <Loading text="Checking the project…" />;
  return (
    <WorkPage
      title={p.name}
      text={p.folder}
      actions={
        <>
          <span className={`af-chip ${p.check.met === p.check.total ? "text-green" : "text-yellow"}`}>
            {p.check.met} of {p.check.total} met
          </span>
          <button type="button" className="af-btn" disabled={again.isPending} onClick={() => again.mutate(undefined)}>
            <RefreshCw aria-hidden size={14} className={again.isPending ? "animate-spin" : ""} /> Check again
          </button>
        </>
      }
    >
      <Rows project={p} />
      <div className="grid gap-4 md:grid-cols-2">
        <Pace project={p} />
        <Setup project={p} />
      </div>
      <Card title="Workflows" aside={p.team.own ? "From this project's own factory/ folder" : "Built in, from OpenFactory"}>
        <ul className="grid gap-3 md:grid-cols-2">
          {p.team.workflows.map((w) => (
            <li key={`${w.factory}-${w.id}`} className="flex flex-col rounded-2xl bg-in p-4">
              <h3 className="text-[15px] font-medium">{w.name}</h3>
              <p className="mt-1 text-[13px] text-fg-2">{w.does}</p>
              <ol className="mt-3 flex flex-wrap gap-x-1.5 gap-y-1 text-[12px] text-fg-3" aria-label="Steps">
                {w.steps.map((s, i) => (
                  <li key={i} className={s.asks ? "text-yellow" : ""} title={s.asks ? `Asks: ${s.asks}` : s.by ? `By: ${s.by}` : undefined}>
                    {s.title}
                    {i < w.steps.length - 1 ? <span aria-hidden> →</span> : null}
                  </li>
                ))}
              </ol>
              <button type="button" className="af-btn mt-4 self-start" onClick={() => setFlow(w)}>
                <Play aria-hidden size={13} className="text-primary" /> Start
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-fg-3">
          The agent asks you before a <span className="text-yellow">yellow</span> step.
        </p>
      </Card>
      <Card title="Roles">
        <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          {p.team.roles.map((r) => (
            <li key={`${r.factory}-${r.id}`} className="text-[13px]">
              <h3 className="text-[14px] font-medium">
                {r.name} {r.edits ? null : <span className="font-normal text-fg-3">changes no file</span>}
              </h3>
              <p className="text-fg-2">{r.does}</p>
              {r.never ? <p className="text-fg-3">Never: {r.never}</p> : null}
            </li>
          ))}
        </ul>
      </Card>
      <Modal open={flow !== null} onClose={() => setFlow(null)} title={flow?.name ?? ""} description={flow?.does}>
        {flow ? <StartWorkflow folder={p.folder} flow={flow} /> : null}
      </Modal>
    </WorkPage>
  );
}

function Rows({ project }: { project: ProjectDetail }) {
  return (
    <Card title="Ready for agents?" aside="Only reads. It runs nothing of the project.">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {STATIONS.map((s) => {
          const rows = project.check.rows.filter((r) => r.station === s);
          return (
            <section key={s} aria-label={s}>
              <h3 className="mb-2 text-[13px] text-fg-3 capitalize">{s}</h3>
              <ul className="flex flex-col gap-3">
                {rows.map((r) => (
                  <li key={r.id} className="flex gap-2 text-[13px]">
                    {r.state === "pass" ? (
                      <Check role="img" aria-label="Met" size={15} className="mt-0.5 shrink-0 text-green" />
                    ) : r.state === "fail" ? (
                      <X role="img" aria-label="Missing" size={15} className="mt-0.5 shrink-0 text-red" />
                    ) : (
                      <CircleHelp role="img" aria-label="Your answer is needed" size={15} className="mt-0.5 shrink-0 text-yellow" />
                    )}
                    <div className="min-w-0">
                      <p>{r.title}</p>
                      {r.evidence.slice(0, 2).map((e, i) => (
                        <p key={i} className="break-words text-fg-3">
                          {e.what} {e.file ? <span className="af-mono">{e.file}{e.line ? `:${e.line}` : ""}</span> : null}
                        </p>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {project.check.findings.length ? (
        <details className="mt-5 border-t border-line-soft pt-4 text-[13px]">
          <summary className="cursor-pointer text-fg-2">What to improve ({project.check.findings.length})</summary>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-fg-2">
            {project.check.findings.map((f, i) => (
              <li key={i}>{f.text}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

function Pace({ project }: { project: ProjectDetail }) {
  const { days = [], now, before } = project.pace;
  const top = Math.max(1, ...days);
  return (
    <Card title="Shipped" aside="Last 14 days, from Git">
      {now ? (
        <>
          <p className="text-[30px] leading-none font-medium tracking-tight">
            {now.shipped} <span className="text-[14px] tracking-normal text-fg-3">in 7 days, {before?.shipped ?? 0} in the 7 days before</span>
          </p>
          <div className="mt-4 flex h-14 items-end gap-0.5" role="img" aria-label={`Changes per day: ${days.join(", ")}`}>
            {days.map((d, i) => (
              <span key={i} title={`${d}`} className="flex-1 rounded-t-[4px]" style={{ height: d ? `${(d / top) * 100}%` : 2, background: d ? "var(--af-green)" : "var(--af-panel-3)" }} />
            ))}
          </div>
          <p className="mt-3 text-[13px] text-fg-3">{now.repairs ? `${now.repairs} of them were repairs.` : "No repairs this week."}</p>
        </>
      ) : (
        <p className="text-[13px] text-fg-3">This folder has no Git history yet.</p>
      )}
    </Card>
  );
}

/** Show the files that OpenFactory would add, then add them after a yes. */
function Setup({ project }: { project: ProjectDetail }) {
  const plan = useChange(() => wb.setupProject(project.folder, false));
  const write = useChange(() => wb.setupProject(project.folder, true));
  const said = write.data ?? plan.data;
  return (
    <Card title="Set it up">
      <p className="text-[13px] text-fg-2">OpenFactory can add the parts that are missing: rules for agents, workflow pages and a check. It adds new files only. It never changes a file that is there.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="af-btn" disabled={plan.isPending} onClick={() => plan.mutate(undefined)}>
          {plan.isPending ? "Looking…" : "Show what it would add"}
        </button>
        {plan.data && !write.data ? (
          <button type="button" className="af-btn af-btn-primary" disabled={write.isPending} onClick={() => write.mutate(undefined)}>
            {write.isPending ? "Adding…" : "Add these files"}
          </button>
        ) : null}
      </div>
      {said ? <pre className="af-mono mt-3 max-h-72 overflow-auto rounded-xl bg-in p-3 whitespace-pre-wrap text-fg-2">{said.text}</pre> : null}
      <Problem error={plan.error ?? write.error} />
    </Card>
  );
}

function StartWorkflow({ folder, flow }: { folder: string; flow: WorkflowRead }) {
  const router = useRouter();
  const accounts = useAccountList();
  const [subject, setSubject] = useState("");
  const [picked, setPicked] = useState<AccountChoice | null>(null);
  const choice = picked ?? { account_id: firstAccount(accounts)?.id ?? "", model: "" };
  const start = useChange(wb.startWorkflow, (chat) => router.push(`/chats?chat=${chat.id}`));
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start.mutate({ ...choice, folder, factory: flow.factory, workflow: flow.id, subject: subject.trim(), mode: "edit" });
      }}
    >
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        What is it about?
        <textarea data-autofocus rows={4} className="af-input resize-y font-normal" placeholder="Leave it empty, and the agent finds the work itself." value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      {flow.done ? <p className="text-[13px] text-fg-3">Done when: {flow.done}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AccountSelect name="this workflow" accounts={accounts} value={choice} onChange={setPicked} />
        <button type="submit" className="af-btn af-btn-primary" disabled={!choice.account_id || start.isPending}>
          {start.isPending ? "Starting…" : "Start in a chat"}
        </button>
      </div>
      <Problem error={start.error} />
    </form>
  );
}
