"use client";
import { useState } from "react";
import { BrandMark } from "@/components/workbench/BrandMark";
import { DotChart } from "@/components/workbench/DotChart";
import { LimitLine } from "@/components/workbench/Meter";
import { Card, Loading, Problem, WorkPage } from "@/components/workbench/Page";
import { useAccounts, useClock, useUsage } from "@/hooks/workbench";
import { engineColor, longFirst, tokens, until, type AccountRead } from "@/lib/workbench";

const RANGES = [7, 30, 60];

export function UsageView() {
  const [days, setDays] = useState(7);
  const usage = useUsage(days);
  const accounts = (useAccounts().data?.accounts ?? []).filter((a) => a.enabled);
  const now = useClock();
  const data = usage.data;
  const used = data?.accounts.filter((s) => s.total > 0) ?? [];
  const limited = accounts.filter((a) => a.windows.length);
  return (
    <WorkPage
      title="Usage."
      soft="All accounts together."
      text="New tokens are what a model reads for the first time and what it writes. Agent Fleet counts them from the records on this computer."
      actions={
        <div role="group" aria-label="Time" className="flex rounded-full bg-panel p-1">
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={days === r} className={`rounded-full px-3.5 py-1.5 text-[13px] ${days === r ? "bg-panel-3 text-fg" : "text-fg-3 hover:text-fg"}`} onClick={() => setDays(r)}>
              {r} days
            </button>
          ))}
        </div>
      }
    >
      <Problem error={usage.error} />
      {!data && usage.isPending ? <Loading text="Counting…" /> : null}
      {data ? (
        <>
          {!data.ready ? (
            <p role="status" className="text-[13px] text-yellow">
              Agent Fleet reads your history for the first time. The numbers grow for a minute.
            </p>
          ) : null}
          <Card title={`Tokens, last ${data.days.length} days`} aside={<span className="tabular-nums">{tokens(data.today)} today</span>}>
            <p className="mb-4 text-[44px] leading-none font-medium tracking-[-0.04em]">
              {tokens(data.total)}{" "}
              <span className="text-[14px] tracking-normal text-fg-3">
                new, and {tokens(data.cached)} read again from the cache
              </span>
            </p>
            <DotChart axis days={data.days} series={used} rows={14} height={170} label={`Tokens per day in ${data.days.length} days`} />
            <table className="mt-6 w-full text-[14px]">
              <caption className="sr-only">Tokens for each account</caption>
              <thead className="text-left text-[12px] text-fg-3">
                <tr>
                  <th scope="col" className="pb-1 font-normal">Account</th>
                  <th scope="col" className="w-[40%] pb-1 font-normal max-sm:hidden">Share</th>
                  <th scope="col" className="pb-1 text-right font-normal">New</th>
                  <th scope="col" className="w-28 pb-1 text-right font-normal">From cache</th>
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((s) => (
                  <tr key={s.account_id}>
                    <td className="py-1.5 pr-3">
                      <span className="flex items-center gap-2">
                        <BrandMark engine={s.engine} /> {s.label} <span className="text-[12px] text-fg-3">{s.source === "Agent Fleet" ? "only from Agent Fleet, with its cache" : ""}</span>
                      </span>
                    </td>
                    <td className="max-sm:hidden">
                      <Bar value={s.total} top={Math.max(1, ...data.accounts.map((x) => x.total))} color={engineColor(s.engine)} />
                    </td>
                    <td className="text-right tabular-nums">{tokens(s.total)}</td>
                    <td className="text-right text-fg-3 tabular-nums">{s.cached ? tokens(s.cached) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      ) : null}
      {limited.length ? (
        <>
          <Pace accounts={limited} now={now} />
          <Card title="Limits now">
            <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
              {limited.map((a) => (
                <div key={a.id}>
                  <h3 className="mb-2 flex items-center gap-2 text-[14px] font-medium">
                    <BrandMark engine={a.engine} /> {a.label} {a.plan ? <span className="font-normal text-fg-3">{a.plan}</span> : null}
                  </h3>
                  <div className="flex flex-col gap-3">
                    {longFirst(a.windows).map((w) => (
                      <LimitLine key={w.key} account={a} window={w} now={now} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </>
      ) : null}
      {data ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Ranking title="Models" rows={data.models.map((m) => ({ name: m.model || "Usual model", engine: m.engine, value: m.tokens }))} />
          <Ranking title="Projects" rows={data.projects.map((p) => ({ name: p.project || "No folder", value: p.tokens }))} />
        </div>
      ) : null}
      {data ? (
        <p className="text-[13px] text-fg-3">
          Team runs in this time: {data.runs.count}, with {data.runs.agents} agents. They used {tokens(data.runs.tokens)} tokens. This number also counts what was read again from the cache.
        </p>
      ) : null}
    </WorkPage>
  );
}

function Bar({ value, top, color }: { value: number; top: number; color: string }) {
  return (
    <div className="h-1.5" aria-hidden>
      <div className="h-full rounded-r-[4px]" style={{ width: `${(value / top) * 100}%`, minWidth: value > 0 ? 3 : 0, background: color }} />
    </div>
  );
}

function Ranking({ title, rows }: { title: string; rows: { name: string; engine?: string; value: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Card title={title}>
      {rows.length === 0 ? <p className="text-[13px] text-fg-3">Nothing yet.</p> : null}
      <ul className="flex flex-col gap-2.5">
        {rows.slice(0, 8).map((r, i) => (
          <li key={i} className="text-[13px]">
            <div className="mb-1 flex items-center gap-2">
              {r.engine ? <BrandMark engine={r.engine} size={13} /> : null}
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              <span className="text-fg-3 tabular-nums">{tokens(r.value)}</span>
            </div>
            <Bar value={r.value} top={top} color={r.engine ? engineColor(r.engine) : "var(--af-text-3)"} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** For each account: does its limit last until it starts again? */
function Pace({ accounts, now }: { accounts: AccountRead[]; now: number }) {
  const rows = accounts.flatMap((a) => {
    const main = a.windows.filter((w) => w.main);
    const soon = main.filter((w) => w.runs_out_at).sort((x, y) => Date.parse(x.runs_out_at ?? "") - Date.parse(y.runs_out_at ?? ""))[0];
    const shown = soon ?? main.find((w) => w.key === "seven_day") ?? main[0];
    return shown ? [{ a, w: shown }] : [];
  });
  const warns = rows.some((r) => r.w.runs_out_at || r.w.used_pct >= 97);
  return (
    <Card title="At this pace, an estimate" tone={warns ? "you" : undefined}>
      <ul className="flex flex-col gap-3 text-[14px]">
        {rows.map(({ a, w }) => {
          const out = w.runs_out_at ? Date.parse(w.runs_out_at) : null;
          const reset = w.resets_at ? Date.parse(w.resets_at) : null;
          const share = w.used_pct >= 97 ? 0 : out && reset && reset > now ? Math.max(3, ((out - now) / (reset - now)) * 100) : 100;
          const name = w.label.toLowerCase();
          return (
            <li key={a.id} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[160px_1fr_230px]">
              <span className="flex min-w-0 items-center gap-2">
                <BrandMark engine={a.engine} /> <span className="truncate">{a.label}</span>
              </span>
              <span aria-hidden className="relative h-3">
                <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-line" />
                <span className="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full" style={{ width: `${share}%`, background: engineColor(a.engine) }} />
                {share < 100 ? <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-yellow ring-2 ring-panel" style={{ left: `${Math.max(1, share)}%` }} /> : null}
              </span>
              <span className={share < 100 ? "text-yellow" : "text-fg-3"}>
                {w.used_pct >= 97 ? `No room left (${name})` : out ? `Runs out ${until(w.runs_out_at, now) ?? "now"} (${name})` : `Lasts until its ${name} is over`}
              </span>
            </li>
          );
        })}
      </ul>
      <div aria-hidden className="mt-1 hidden gap-x-4 text-[12px] text-fg-3 sm:grid sm:grid-cols-[160px_1fr_230px]">
        <span />
        <span className="flex justify-between">
          <span>now</span>
          <span>starts again</span>
        </span>
      </div>
    </Card>
  );
}
