"use client";
import { ChevronRight } from "lucide-react";
import { formatCount } from "@/lib/format";
import type { AgentRead } from "@/lib/types";

/** Tokens per agent (from Claude Code's stream). Shows which agent used most of the run's tokens. */
export function AgentTokens({ agents }: { agents: AgentRead[] }) {
  const rows = agents
    .filter((a) => (a.input_tokens ?? 0) + (a.output_tokens ?? 0) > 0)
    .sort((a, b) => (b.input_tokens ?? 0) + (b.output_tokens ?? 0) - ((a.input_tokens ?? 0) + (a.output_tokens ?? 0)));
  if (rows.length === 0) return null;
  const total = rows.reduce((sum, a) => sum + (a.input_tokens ?? 0) + (a.output_tokens ?? 0), 0);
  return (
    <details className="group mt-3 rounded-md border border-line-soft bg-panel-2/40" aria-label="Tokens per agent">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-fg-2 hover:text-fg">
        <ChevronRight aria-hidden size={13} className="transition-transform group-open:rotate-90" />
        Who used the tokens ({formatCount(total)} in all)
      </summary>
      <table className="w-full border-t border-line-soft text-[12px]">
        <thead>
          <tr className="text-left text-fg-3">
            <th scope="col" className="px-3 py-1.5 font-medium">Agent</th>
            <th scope="col" className="px-3 py-1.5 font-medium">Model</th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">Input</th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">Output</th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {rows.map((a) => {
            const used = (a.input_tokens ?? 0) + (a.output_tokens ?? 0);
            return (
              <tr key={a.id}>
                <td className="px-3 py-1.5 text-fg">{a.name}</td>
                <td className="px-3 py-1.5 text-fg-2">{a.model_alias}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatCount(a.input_tokens ?? 0)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatCount(a.output_tokens ?? 0)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-fg-2">{Math.round((used / total) * 100)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-line-soft px-3 py-1.5 text-[11px] text-fg-3">
        Input counts everything the model read again on each step (most of it from the cache).
      </p>
    </details>
  );
}
