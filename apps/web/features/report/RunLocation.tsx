"use client";
import { Check, Copy, FileCode2, FolderOpen, GitBranch, MapPin } from "lucide-react";
import { useState } from "react";
import { useRunLocation } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";

function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button type="button" className="af-icon-btn shrink-0" aria-label={`Copy the path ${path}`} title={copied ? "Copied" : "Copy path"} onClick={() => void copy()}>
      {copied ? <Check aria-hidden size={13} /> : <Copy aria-hidden size={13} />}
    </button>
  );
}

/** Where the run's files are: the folder (with Git branch) and, for coding runs, the agent briefs. */
export function RunLocation({ runId, live }: { runId: string; live: boolean }) {
  const location = useRunLocation(runId, live);
  const [problem, setProblem] = useState<string | null>(null);
  const where = location.data;
  if (!where) return null;
  const open = async (target: "folder" | "briefs") => {
    setProblem(null);
    try {
      await api.openRunFolder(runId, target);
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };
  return (
    <section aria-label="Where your files are" className="mt-4 rounded-md border border-line-soft bg-panel-2/40 text-[12px]">
      <h3 className="flex items-center gap-1.5 border-b border-line-soft px-3 py-2 font-medium text-fg">
        <MapPin aria-hidden size={13} className="text-primary" /> Where your files are
      </h3>
      <div className="flex flex-col gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="w-[86px] shrink-0 text-fg-3">{where.own_folder ? "Run folder" : "Project folder"}</span>
          <span className="af-mono min-w-0 flex-1 truncate text-fg" title={where.folder}>
            {where.folder}
          </span>
          <CopyPath path={where.folder} />
          <button type="button" className="af-btn shrink-0" onClick={() => void open("folder")}>
            <FolderOpen aria-hidden size={13} /> Open folder
          </button>
        </div>
        {where.git_branch ? (
          <div className="flex items-center gap-2">
            <span className="w-[86px] shrink-0 text-fg-3">Git branch</span>
            <span className="af-mono flex min-w-0 flex-1 items-center gap-1 truncate text-fg">
              <GitBranch aria-hidden size={12} /> {where.git_branch}
            </span>
            <span className="shrink-0 text-fg-3">Not pushed</span>
          </div>
        ) : null}
        {where.briefs_folder ? (
          <div className="flex items-center gap-2">
            <span className="w-[86px] shrink-0 text-fg-3">Agent briefs</span>
            <span className="af-mono min-w-0 flex-1 truncate text-fg" title={where.briefs_folder}>
              {where.briefs_folder}
            </span>
            <CopyPath path={where.briefs_folder} />
            <button type="button" className="af-btn shrink-0" onClick={() => void open("briefs")}>
              <FileCode2 aria-hidden size={13} /> Open briefs
            </button>
          </div>
        ) : null}
        {problem ? (
          <p role="alert" className="text-red">
            Could not open the folder: {problem}
          </p>
        ) : null}
      </div>
    </section>
  );
}
