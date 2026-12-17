"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, GitBranch, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { queryKeys } from "@/hooks/queries";
import { api, errorMessage } from "@/lib/api";
import type { FolderCheck } from "@/lib/types";

/** Wait this long after the last key press before the folder check runs. */
export const CHECK_DELAY_MS = 400;

function useDebounced(value: string, delay: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

interface FolderFieldProps {
  id: string;
  value: string;
  onChange: (path: string) => void;
  /** Called with the latest check result (null while no check is done). */
  onCheck: (check: FolderCheck | null) => void;
  /** Show the Git status and the "Start Git here" button. */
  showGit: boolean;
}

/**
 * Folder path input. It checks the folder with the API and shows a green line ("Agent Fleet can use this
 * folder") or a red line with the reason. Recent folders appear as chips.
 */
export function FolderField({ id, value, onChange, onCheck, showGit }: FolderFieldProps) {
  const path = useDebounced(value.trim(), CHECK_DELAY_MS);
  const queryClient = useQueryClient();
  const recent = useQuery({ queryKey: queryKeys.recentFolders, queryFn: api.recentFolders, staleTime: 30_000 });
  const check = useQuery({
    queryKey: ["folder-check", path],
    queryFn: () => api.checkFolder(path),
    enabled: path !== "",
    staleTime: 5_000,
    retry: false,
  });
  const gitInit = useMutation({
    mutationFn: () => api.gitInit(path),
    onSuccess: (result) => queryClient.setQueryData(["folder-check", path], result),
  });

  const result = path !== "" && path === value.trim() ? (check.data ?? null) : null;
  useEffect(() => {
    onCheck(result);
  }, [result, onCheck]);

  const checking = value.trim() !== "" && (path !== value.trim() || check.isFetching);
  const folders = (recent.data ?? []).filter((f) => f !== value.trim()).slice(0, 5);

  return (
    <div className="flex flex-col gap-1.5">
      <input
        id={id}
        className="af-input af-mono"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={"D:\\projects\\my-repo"}
        spellCheck={false}
        autoComplete="off"
      />
      {folders.length ? (
        <div role="group" aria-label="Recent folders" className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-fg-3">Recent:</span>
          {folders.map((f) => (
            <button key={f} type="button" className="af-chip af-mono" title={f} onClick={() => onChange(f)}>
              {f.length > 42 ? `…${f.slice(-41)}` : f}
            </button>
          ))}
        </div>
      ) : null}
      <div aria-live="polite" className="text-[12px]" data-testid="folder-check">
        {value.trim() === "" ? null : checking ? (
          <span className="text-fg-3">Checking the folder…</span>
        ) : check.error ? (
          <span className="flex items-center gap-1.5 text-red">
            <XCircle aria-hidden size={14} /> Cannot check the folder: {errorMessage(check.error)}
          </span>
        ) : result ? (
          <FolderStatus
            result={result}
            showGit={showGit}
            onGitInit={() => gitInit.mutate()}
            gitInitPending={gitInit.isPending}
            gitInitError={gitInit.error ? errorMessage(gitInit.error) : null}
          />
        ) : null}
      </div>
    </div>
  );
}

function FolderStatus({
  result,
  showGit,
  onGitInit,
  gitInitPending,
  gitInitError,
}: {
  result: FolderCheck;
  showGit: boolean;
  onGitInit: () => void;
  gitInitPending: boolean;
  gitInitError: string | null;
}) {
  if (!result.ok) {
    return (
      <span className="flex items-center gap-1.5 text-red">
        <XCircle aria-hidden size={14} /> Cannot access: {result.reason}
      </span>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-1.5 text-green">
        <CheckCircle2 aria-hidden size={14} /> Can access: {result.reason}
      </span>
      {showGit ? (
        result.is_git ? (
          <span className="flex items-center gap-1.5 text-fg-2">
            <GitBranch aria-hidden size={13} /> Git repository{result.branch ? ` on branch ${result.branch}` : ""}. The run
            works on a new branch and never pushes.
            {result.has_uncommitted_changes ? (
              <span className="text-orange"> It has uncommitted changes: commit them first to keep them apart.</span>
            ) : null}
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-2 text-orange">
            This folder is not a Git repository. Without Git you cannot easily undo the agents&apos; changes.
            <button type="button" className="af-btn" onClick={onGitInit} disabled={gitInitPending}>
              {gitInitPending ? "Starting Git…" : "Start Git here"}
            </button>
            {gitInitError ? <span className="text-red">{gitInitError}</span> : null}
          </span>
        )
      ) : null}
    </div>
  );
}
