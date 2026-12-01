"use client";
import { Download, FileText, FolderDown } from "lucide-react";
import { useRunFiles } from "@/hooks/queries";
import { runFileUrl } from "@/lib/api";
import { formatBytes } from "@/lib/format";

/** The files that the run created in its working folder, with download links. Shown under the answer. */
export function RunFiles({ runId, live }: { runId: string; live: boolean }) {
  const files = useRunFiles(runId, live);
  const items = files.data ?? [];
  if (items.length === 0) return null;
  return (
    <section aria-label="Files from this run" className="mt-4 rounded-md border border-line-soft bg-panel-2/40">
      <h3 className="flex items-center gap-1.5 border-b border-line-soft px-3 py-2 text-[12px] font-medium text-fg">
        <FolderDown aria-hidden size={13} className="text-primary" /> Files from this run ({items.length})
      </h3>
      <ul className="max-h-[260px] divide-y divide-line-soft overflow-y-auto">
        {items.map((f) => (
          <li key={f.path} className="flex items-center gap-2 px-3 py-1.5 text-[12px]">
            <FileText aria-hidden size={13} className="shrink-0 text-fg-3" />
            <span className="af-mono min-w-0 flex-1 truncate text-fg" title={f.path}>
              {f.path}
            </span>
            <span className="shrink-0 tabular-nums text-fg-3">{formatBytes(f.size)}</span>
            <a className="af-icon-btn shrink-0" href={runFileUrl(runId, f.path)} download aria-label={`Download ${f.path}`} title="Download">
              <Download aria-hidden size={13} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
