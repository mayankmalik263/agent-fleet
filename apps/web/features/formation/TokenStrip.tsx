"use client";
import { GitBranch } from "lucide-react";
import { useRunLocation } from "@/hooks/queries";
import { formatCount } from "@/lib/format";
import { agentTint } from "@/lib/graph";
import type { AgentRead } from "@/lib/types";

/** Who used the tokens, as one bar, plus where the run's files are. */
export function TokenStrip({ runId, agents, live }: { runId: string; agents: readonly AgentRead[]; live: boolean }) {
  const location = useRunLocation(runId, live);
  const rows = agents
    .map((a) => ({ agent: a, total: (a.input_tokens ?? 0) + (a.output_tokens ?? 0) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  const total = rows.reduce((sum, r) => sum + r.total, 0);
  const where = location.data;
  if (total === 0 && !where) return null;

  return (
    <section aria-label="Tokens and files" className="af-panel flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 text-[13px]">
      {total > 0 ? (
        <div className="flex min-w-[260px] flex-1 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-fg-2">Tokens used</span>
            <span className="font-medium text-fg tabular-nums">{formatCount(total)}</span>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-panel-2" role="img" aria-label={rows.map((r) => `${r.agent.name} ${formatCount(r.total)}`).join(", ")}>
            {rows.map((r) => (
              <span key={r.agent.id} style={{ width: `${(r.total / total) * 100}%`, background: `var(--af-tint-${agentTint(r.agent)})` }} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-fg-2">
            {rows.slice(0, 6).map((r) => (
              <li key={r.agent.id} className="inline-flex items-center gap-1.5">
                <i aria-hidden className="inline-block h-2 w-2 rounded-[2px]" style={{ background: `var(--af-tint-${agentTint(r.agent)})` }} />
                {r.agent.name} <span className="text-fg-3 tabular-nums">{formatCount(r.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {where ? (
        <div className="flex min-w-0 flex-col gap-1 text-[12px]">
          <span className="text-fg-2">{where.own_folder ? "Run folder" : "Project folder"}</span>
          <span className="truncate font-mono text-fg" title={where.folder}>
            {where.folder}
          </span>
          {where.git_branch ? (
            <span className="inline-flex items-center gap-1.5 font-mono text-fg-2">
              <GitBranch aria-hidden size={12} /> {where.git_branch}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
