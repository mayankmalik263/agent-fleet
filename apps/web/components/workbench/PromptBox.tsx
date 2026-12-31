"use client";
import { ArrowUp, FolderClosed } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FolderField } from "@/features/runs/FolderField";
import type { FolderCheck } from "@/lib/types";
import { folderName, MODES, type AccountChoice, type AccountRead, type ChatMode } from "@/lib/workbench";
import { AccountPicker } from "./AccountPicker";
import { Modal } from "../ui/Modal";

interface PromptBoxProps {
  text: string;
  onText: (text: string) => void;
  onSend: () => void;
  busy: boolean;
  accounts: AccountRead[];
  choice: AccountChoice;
  onChoice: (choice: AccountChoice) => void;
  mode: ChatMode;
  onMode: (mode: ChatMode) => void;
  /** Leave out in a chat: a chat stays in its folder. */
  folder?: string;
  onFolder?: (folder: string) => void;
  label: string;
  placeholder: string;
  sendLabel: string;
  rows?: number;
  up?: boolean;
  autoFocus?: boolean;
  extra?: ReactNode;
}

/** The message box with its folder, its account and what the agent may do. Enter sends, Shift+Enter makes a new line. */
export function PromptBox(props: PromptBoxProps) {
  const { text, onText, onSend, busy, accounts, choice, onChoice, mode, onMode, folder, onFolder, label, placeholder, sendLabel, rows = 3, up, autoFocus, extra } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  const [asking, setAsking] = useState(false);
  const modeId = useId();
  useEffect(() => {
    if (autoFocus) box.current?.focus();
  }, [autoFocus]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(320, el.scrollHeight)}px`;
  }, [text]);
  const ready = text.trim() !== "" && choice.account_id !== "" && !busy;
  return (
    <form
      className="af-prompt"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSend();
      }}
    >
      <textarea
        ref={box}
        rows={rows}
        maxLength={100_000}
        aria-label={label}
        placeholder={placeholder}
        className="px-5 pt-4 pb-2 text-[16px] leading-relaxed"
        value={text}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (ready) onSend();
          }
        }}
      />
      <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
        {onFolder ? (
          <button type="button" className="af-btn max-w-[220px]" title={folder || "A new, empty folder"} onClick={() => setAsking(true)}>
            <FolderClosed aria-hidden size={14} className="shrink-0 text-yellow" />
            <span className="truncate">{folder ? folderName(folder) : "No folder"}</span>
          </button>
        ) : null}
        <label htmlFor={modeId} className="sr-only">
          What the agent may do
        </label>
        <select id={modeId} className="af-btn cursor-pointer" value={mode} title={MODES.find((m) => m.value === mode)?.text} onChange={(e) => onMode(e.target.value as ChatMode)}>
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        {extra}
        <span className="ml-auto flex items-center gap-2">
          <AccountPicker accounts={accounts} value={choice} onChange={onChoice} up={up} />
          <button type="submit" className="af-btn af-btn-primary h-9 w-9 shrink-0 justify-center p-0" disabled={!ready} aria-label={sendLabel} title={sendLabel}>
            <ArrowUp aria-hidden size={17} />
          </button>
        </span>
      </div>
      {onFolder ? <FolderDialog open={asking} folder={folder ?? ""} onClose={() => setAsking(false)} onFolder={onFolder} /> : null}
    </form>
  );
}

export function FolderDialog({ open, folder, onClose, onFolder }: { open: boolean; folder: string; onClose: () => void; onFolder: (folder: string) => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Choose a folder" description="The agent works only in this folder.">
      {open ? <FolderChoice folder={folder} onClose={onClose} onFolder={onFolder} /> : null}
    </Modal>
  );
}

function FolderChoice({ folder, onClose, onFolder }: { folder: string; onClose: () => void; onFolder: (folder: string) => void }) {
  const [path, setPath] = useState(folder);
  const [check, setCheck] = useState<FolderCheck | null>(null);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={id} className="text-[13px] font-medium">
        Full path of the folder
      </label>
      <FolderField id={id} value={path} onChange={setPath} onCheck={setCheck} showGit={false} />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className="af-btn"
          onClick={() => {
            onFolder("");
            onClose();
          }}
        >
          Use no folder
        </button>
        <button
          type="button"
          className="af-btn af-btn-primary"
          disabled={!check?.ok}
          onClick={() => {
            onFolder(check?.path ?? path.trim());
            onClose();
          }}
        >
          Use this folder
        </button>
      </div>
    </div>
  );
}
