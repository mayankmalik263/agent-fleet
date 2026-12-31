"use client";
import { ArrowUp, LogIn, Pencil, Plus, Power, RefreshCw, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { AccountSelect } from "@/components/workbench/AccountPicker";
import { BrandMark } from "@/components/workbench/BrandMark";
import { DotChart } from "@/components/workbench/DotChart";
import { LimitLine } from "@/components/workbench/Meter";
import { Card, Loading, Problem, WorkPage } from "@/components/workbench/Page";
import { useAccounts, useChange, useClock, useNowWorking, useUsage } from "@/hooks/workbench";
import {
  ago,
  longFirst,
  ROLES,
  STATUS_TEXT,
  tokens,
  wb,
  type AccountRead,
  type AccountsRead,
  type EngineId,
  type FoundAccount,
  type RoleId,
  type ToolRead,
  type UsageRead,
} from "@/lib/workbench";

export function AccountsView() {
  const accounts = useAccounts();
  const usage = useUsage(7).data;
  const [adding, setAdding] = useState(false);
  const data = accounts.data;
  const connected = data?.accounts.filter((a) => a.enabled && (a.status === "ready" || a.status === "full")).length ?? 0;
  return (
    <WorkPage
      title="Accounts."
      soft="Use the plans you already have."
      text="Each account keeps its own sign-in on this computer. Agent Fleet asks the official tools and never opens your passwords or keys."
      actions={
        <>
          <span className="af-chip text-green">{connected} connected</span>
          <button type="button" className="af-btn af-btn-primary" onClick={() => setAdding(true)}>
            <Plus aria-hidden size={14} /> Add an account
          </button>
        </>
      }
    >
      <Problem error={accounts.error} />
      {accounts.isPending ? <Loading text="Asking your tools…" /> : null}
      {data ? (
        <>
          <ul className="grid gap-4 md:grid-cols-2" aria-label="Your accounts">
            {data.accounts.map((a, i) => (
              <AccountCard key={a.id} account={a} usage={usage} before={i > 0 ? data.accounts.map((x) => x.id) : null} />
            ))}
          </ul>
          {data.found.length ? <Found found={data.found} /> : null}
          <Roles data={data} />
          <MissingTools tools={data.tools} />
        </>
      ) : null}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add an account" description="One sign-in, then it stays.">
        {adding && data ? <AddAccount data={data} onClose={() => setAdding(false)} /> : null}
      </Modal>
    </WorkPage>
  );
}

function AccountCard({ account: a, usage, before }: { account: AccountRead; usage: UsageRead | undefined; before: string[] | null }) {
  const now = useClock();
  const busy = useNowWorking().data?.items.filter((i) => i.status === "working" && i.account === a.label).length ?? 0;
  const [name, setName] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const update = useChange((body: { label?: string; enabled?: boolean }) => wb.updateAccount(a.id, body), () => setName(null));
  const check = useChange(() => wb.checkAccount(a.id));
  const remove = useChange(() => wb.removeAccount(a.id));
  const first = useChange((ids: string[]) => wb.orderAccounts([a.id, ...ids.filter((i) => i !== a.id)]));
  const series = usage?.accounts.find((s) => s.account_id === a.id);
  const windows = longFirst(a.windows.filter((w) => w.main));
  const checking = a.checking || check.isPending;
  const asks = a.status === "signed_out" || a.status === "not_installed" || a.status === "problem";
  return (
    <li className="af-card flex flex-col gap-4 p-5" data-tone={asks || a.status === "full" ? "you" : undefined} data-testid="account-card" style={{ opacity: a.enabled ? 1 : 0.6 }}>
      <div className="flex items-start gap-3">
        <BrandMark engine={a.engine} size={22} />
        <div className="min-w-0 flex-1">
          {name === null ? (
            <h2 className="truncate text-[17px] leading-6 font-semibold tracking-tight">{a.label}</h2>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) update.mutate({ label: name.trim() });
              }}
            >
              <input autoFocus aria-label="Name of the account" className="af-input min-w-0 flex-1" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              <button type="submit" className="af-btn af-btn-primary" disabled={!name.trim()}>
                Save
              </button>
              <button type="button" className="af-btn" onClick={() => setName(null)}>
                Cancel
              </button>
            </form>
          )}
          <p className="truncate text-[13px] text-fg-3" title={a.email ?? undefined}>
            {[a.engine_name, a.email].filter(Boolean).join(" · ")}
          </p>
        </div>
        <span className={`shrink-0 text-[13px] ${busy ? "text-fg" : asks || a.status === "full" ? "text-yellow" : "text-fg-3"}`}>
          {!a.enabled ? "Switched off" : busy ? `${busy} busy` : a.status === "ready" ? (a.plan ?? "Ready") : STATUS_TEXT[a.status]}
        </span>
      </div>

      {asks ? (
        <SignIn account={a} />
      ) : (
        <>
          <div>
            {series && series.total > 0 && usage ? (
              <DotChart days={usage.days} series={[series]} rows={6} height={54} label={`Tokens of ${a.label} in 7 days`} />
            ) : (
              <div className="flex h-[54px] items-end text-[13px] text-fg-3">No tokens in the last 7 days.</div>
            )}
            {series && series.total > 0 ? (
              <p className="mt-2 text-[13px] text-fg-3">
                <span className="text-fg-2 tabular-nums">{tokens(series.total)}</span> new tokens in 7 days, <span className="tabular-nums">{tokens(series.days.at(-1) ?? 0)}</span> today
                {series.source === "Agent Fleet" ? " (only from Agent Fleet)" : ""}
              </p>
            ) : null}
          </div>
          {windows.length ? (
            <div className="flex flex-col gap-3">
              {windows.map((w) => (
                <LimitLine key={w.key} account={a} window={w} now={now} />
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-fg-3">{a.limits_problem ?? (a.limits_reported ? "Its limits come soon." : "This tool does not say its limits.")}</p>
          )}
        </>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-3">
        {removing ? (
          <>
            <span className="flex-1 text-[13px] text-fg-2">Take it out of Agent Fleet? The sign-in stays on this computer.</span>
            <button type="button" className="af-btn af-btn-stop" disabled={remove.isPending} onClick={() => remove.mutate(undefined)}>
              Remove
            </button>
            <button type="button" className="af-btn" onClick={() => setRemoving(false)}>
              Keep it
            </button>
          </>
        ) : (
          <>
            <span className="flex-1 text-[12px] text-fg-3">{checking ? "Checking…" : a.checked_at ? `Checked ${ago(a.checked_at, now)}` : ""}</span>
            <IconButton label={`Check ${a.label} again`} disabled={checking} onClick={() => check.mutate(undefined)} icon={<RefreshCw aria-hidden size={14} className={checking ? "animate-spin" : ""} />} />
            {before ? <IconButton label={`Put ${a.label} first`} onClick={() => first.mutate(before)} icon={<ArrowUp aria-hidden size={14} />} /> : null}
            <IconButton label={`Rename ${a.label}`} onClick={() => setName(a.label)} icon={<Pencil aria-hidden size={14} />} />
            <IconButton label={a.enabled ? `Switch ${a.label} off` : `Switch ${a.label} on`} onClick={() => update.mutate({ enabled: !a.enabled })} icon={<Power aria-hidden size={14} />} />
            <IconButton label={`Remove ${a.label}`} onClick={() => setRemoving(true)} icon={<Trash2 aria-hidden size={14} />} />
          </>
        )}
      </div>
      <Problem error={update.error ?? check.error ?? remove.error ?? first.error} />
    </li>
  );
}

function IconButton({ label, icon, onClick, disabled }: { label: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="af-icon-btn" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  );
}

function SignIn({ account }: { account: Pick<AccountRead, "id" | "label" | "status" | "problem" | "note"> }) {
  const open = useChange(() => wb.signIn(account.id));
  const check = useChange(() => wb.checkAccount(account.id));
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <p className="text-fg-2">
        {account.status === "signed_out" ? "Nobody is signed in here. Open the tool's own sign-in, and choose the right account in the browser." : (account.problem ?? "The tool is not installed.")}
      </p>
      {account.status === "signed_out" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="af-btn af-btn-primary" disabled={open.isPending} onClick={() => open.mutate(undefined)}>
            <LogIn aria-hidden size={14} /> Sign in
          </button>
          <button type="button" className="af-btn" disabled={check.isPending} onClick={() => check.mutate(undefined)}>
            {check.isPending ? "Checking…" : "I signed in"}
          </button>
        </div>
      ) : null}
      {open.data ? (
        <p className="text-fg-3">
          {open.data.opened ? "A new window opened. If you do not see it, type this in a terminal:" : "Type this in a terminal:"}
          <code className="af-mono mt-1 block rounded-lg bg-in px-3 py-2 break-all text-fg-2 select-all">{open.data.command}</code>
        </p>
      ) : null}
      <Problem error={open.error ?? check.error} />
    </div>
  );
}

function Found({ found }: { found: FoundAccount[] }) {
  const add = useChange(wb.addAccount);
  return (
    <Card title="Found on this computer" aside="No new sign-in. It stays where it is.">
      <ul className="flex flex-wrap gap-2">
        {found.map((f) => (
          <li key={`${f.engine}-${f.home ?? f.provider}`}>
            <button type="button" className="af-btn" disabled={add.isPending} onClick={() => add.mutate({ engine: f.engine, label: f.label, home: f.home, provider: f.provider })}>
              <Plus aria-hidden size={13} className="text-primary" />
              <BrandMark engine={f.engine} /> {f.label}
              {f.local ? <span className="text-fg-3">needs its gateway</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <Problem error={add.error} />
    </Card>
  );
}

/** Add one more sign-in of Claude or ChatGPT, or one more free provider of DeepSeek Harness. */
function AddAccount({ data, onClose }: { data: AccountsRead; onClose: () => void }) {
  const tools = data.tools.filter((t) => t.installed && (t.many_accounts || !data.accounts.some((a) => a.engine === t.id) || data.found.some((f) => f.engine === t.id)));
  const [engine, setEngine] = useState<EngineId>(tools[0]?.id ?? "claude");
  const [label, setLabel] = useState("");
  const [provider, setProvider] = useState("");
  const id = useId();
  const add = useChange(wb.addAccount);
  const providers = data.found.filter((f) => f.engine === "deepseek");
  const tool = data.tools.find((t) => t.id === engine);
  if (add.data) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[14px]">
          <strong>{add.data.label}</strong> has its own place now.{add.data.engine === "deepseek" ? "" : " Next, sign in to it."}
        </p>
        {add.data.engine === "deepseek" ? null : <SignIn account={{ ...add.data, status: "signed_out" }} />}
        <button type="button" className="af-btn self-end" onClick={onClose}>
          Done
        </button>
      </div>
    );
  }
  const needsProvider = engine === "deepseek";
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        add.mutate({ engine, label: label.trim(), provider: needsProvider ? provider : null });
      }}
    >
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">Which tool?</legend>
        <div className="grid grid-cols-2 gap-2">
          {tools.map((t) => (
            <label key={t.id} className={`af-row cursor-pointer border ${engine === t.id ? "border-primary/60 bg-panel-2 text-fg" : "border-line-soft"}`}>
              <input type="radio" name="engine" className="sr-only" checked={engine === t.id} onChange={() => setEngine(t.id)} />
              <BrandMark engine={t.id} /> {t.brand}
            </label>
          ))}
        </div>
      </fieldset>
      {needsProvider ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-p`} className="text-[13px] font-medium">
            Which free provider?
          </label>
          <select id={`${id}-p`} className="af-input" value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">Choose one</option>
            {providers.map((p) => (
              <option key={p.provider} value={p.provider ?? ""}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-n`} className="text-[13px] font-medium">
          Its name
        </label>
        <input id={`${id}-n`} data-autofocus className="af-input" maxLength={80} placeholder={engine === "claude" ? "Claude work" : "For example: Work"} value={label} onChange={(e) => setLabel(e.target.value)} />
        {tool?.note ? <p className="text-[13px] text-fg-3">{tool.note}</p> : null}
      </div>
      <Problem error={add.error} />
      <button type="submit" className="af-btn af-btn-primary self-end" disabled={!label.trim() || (needsProvider && !provider) || add.isPending}>
        Add it
      </button>
    </form>
  );
}

function Roles({ data }: { data: AccountsRead }) {
  const set = useChange((roles: Partial<Record<RoleId, { account_id: string; model: string } | null>>) => wb.setRoles(roles));
  return (
    <Card title="Who does what in a team run" aside="You can change it for each agent when you check the plan.">
      <ul className="flex flex-col">
        {ROLES.map((r) => {
          const pick = data.roles[r.id];
          const accounts = r.id === "planner" ? data.accounts.filter((a) => a.can_plan) : data.accounts;
          const auto = accounts.find((a) => a.id === pick?.account_id);
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft py-3 first:border-0 first:pt-0 last:pb-0">
              <div className="min-w-[200px] flex-1">
                <h3 className="text-[14px] font-medium">{r.label}</h3>
                <p className="text-[13px] text-fg-3">{r.text}</p>
              </div>
              <AccountSelect
                name={r.label}
                accounts={accounts}
                noOpus={r.id !== "planner"}
                autoEngine={auto?.engine}
                auto={`Automatic${!pick?.chosen && auto ? ` (${auto.label})` : ""}`}
                value={pick?.chosen && pick.account_id ? { account_id: pick.account_id, model: pick.model } : null}
                onChange={(v) => set.mutate({ [r.id]: v })}
              />
            </li>
          );
        })}
      </ul>
      <Problem error={set.error} />
    </Card>
  );
}

function MissingTools({ tools }: { tools: ToolRead[] }) {
  const missing = tools.filter((t) => !t.installed);
  if (!missing.length) return null;
  return (
    <Card title="Not on this computer">
      <ul className="flex flex-col gap-2 text-[13px] text-fg-2">
        {missing.map((t) => (
          <li key={t.id} className="flex items-center gap-2">
            <BrandMark engine={t.id} /> <strong className="font-medium text-fg">{t.name}</strong> {t.install_hint}
          </li>
        ))}
      </ul>
    </Card>
  );
}
