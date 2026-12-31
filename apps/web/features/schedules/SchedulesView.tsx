"use client";
import { Play, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { AccountSelect, firstAccount } from "@/components/workbench/AccountPicker";
import { BrandMark } from "@/components/workbench/BrandMark";
import { Loading, Problem, WorkPage } from "@/components/workbench/Page";
import { FolderField } from "@/features/runs/FolderField";
import type { FolderCheck } from "@/lib/types";
import { useAccountList, useChange, useClock, useSchedules } from "@/hooks/workbench";
import { ago, everyText, folderName, MODES, until, wb, type AccountChoice, type ChatMode, type ScheduleRead } from "@/lib/workbench";

export function SchedulesView() {
  const schedules = useSchedules();
  const [adding, setAdding] = useState(false);
  return (
    <WorkPage
      title="Schedules."
      soft="Work that starts by itself."
      text="Each time, Agent Fleet starts a new chat with your message. It works only while Agent Fleet runs on this computer."
      actions={
        <button type="button" className="af-btn af-btn-primary" onClick={() => setAdding(true)}>
          <Plus aria-hidden size={14} /> New schedule
        </button>
      }
    >
      <Problem error={schedules.error} />
      {schedules.isPending ? <Loading /> : null}
      {schedules.data?.length === 0 ? <p className="py-10 text-center text-fg-3">No schedule yet. For example: every day, find new bugs in a project.</p> : null}
      <ul className="flex flex-col gap-3">
        {schedules.data?.map((s) => (
          <Row key={s.id} row={s} />
        ))}
      </ul>
      <Modal open={adding} onClose={() => setAdding(false)} title="New schedule">
        {adding ? <Form onClose={() => setAdding(false)} /> : null}
      </Modal>
    </WorkPage>
  );
}

function Row({ row }: { row: ScheduleRead }) {
  const router = useRouter();
  const now = useClock();
  const account = useAccountList().find((a) => a.id === row.account_id);
  const toggle = useChange((on: boolean) => wb.updateSchedule(row.id, on));
  const start = useChange(() => wb.startSchedule(row.id), (chat) => router.push(`/chats?chat=${chat.id}`));
  const remove = useChange(() => wb.removeSchedule(row.id));
  const [removing, setRemoving] = useState(false);
  return (
    <li className="af-card p-5" style={{ opacity: row.enabled ? 1 : 0.65 }}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <h2 className="text-[16px] font-semibold tracking-tight">{row.name}</h2>
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-fg-3">
            {everyText(row.every_minutes)}
            {account ? (
              <span className="inline-flex items-center gap-1.5">
                <BrandMark engine={account.engine} size={13} /> {account.label}
              </span>
            ) : (
              <span className="text-yellow">Its account was removed</span>
            )}
            {row.folder ? <span title={row.folder}>in {folderName(row.folder)}</span> : null}
            <span>{row.enabled ? `next ${until(row.next_at, now) ?? "now"}` : "switched off"}</span>
            {row.last_chat_id ? (
              <Link className="underline underline-offset-4 hover:text-fg" href={`/chats?chat=${row.last_chat_id}`}>
                last {ago(row.last_at, now)}
              </Link>
            ) : null}
          </p>
        </div>
        {removing ? (
          <>
            <button type="button" className="af-btn af-btn-stop" onClick={() => remove.mutate(undefined)}>
              Delete the schedule
            </button>
            <button type="button" className="af-btn" onClick={() => setRemoving(false)}>
              Keep it
            </button>
          </>
        ) : (
          <>
            <button type="button" role="switch" aria-checked={row.enabled} className="af-btn" disabled={toggle.isPending} onClick={() => toggle.mutate(!row.enabled)}>
              {row.enabled ? "On" : "Off"}
            </button>
            <button type="button" className="af-btn" disabled={start.isPending} onClick={() => start.mutate(undefined)}>
              <Play aria-hidden size={13} /> Start now
            </button>
            <button type="button" className="af-icon-btn" aria-label={`Delete ${row.name}`} onClick={() => setRemoving(true)}>
              <Trash2 aria-hidden size={14} />
            </button>
          </>
        )}
      </div>
      <p className="mt-2 line-clamp-2 text-[13px] text-fg-2">{row.message}</p>
      <Problem error={toggle.error ?? start.error ?? remove.error} />
    </li>
  );
}

const EVERY = [60, 360, 1_440, 10_080];

function Form({ onClose }: { onClose: () => void }) {
  const accounts = useAccountList();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [every, setEvery] = useState(1_440);
  const [folder, setFolder] = useState("");
  const [check, setCheck] = useState<FolderCheck | null>(null);
  const [mode, setMode] = useState<ChatMode>("read");
  const [picked, setPicked] = useState<AccountChoice | null>(null);
  const choice = picked ?? { account_id: firstAccount(accounts)?.id ?? "", model: "" };
  const add = useChange(wb.addSchedule, onClose);
  const ready = name.trim() && message.trim() && choice.account_id && (!folder.trim() || check?.ok);
  return (
    <form
      className="flex flex-col gap-4 text-[13px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) add.mutate({ ...choice, name: name.trim(), message: message.trim(), every_minutes: every, folder: folder.trim() ? (check?.path ?? null) : null, mode });
      }}
    >
      <label className="flex flex-col gap-1.5 font-medium">
        Name
        <input data-autofocus className="af-input font-normal" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} placeholder="Find new bugs" />
      </label>
      <label className="flex flex-col gap-1.5 font-medium">
        Message
        <textarea rows={4} className="af-input resize-y font-normal" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Read the last commits and tell me about risky changes." />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 font-medium">
          How often
          <select className="af-input font-normal" value={every} onChange={(e) => setEvery(Number(e.target.value))}>
            {EVERY.map((m) => (
              <option key={m} value={m}>
                {everyText(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 font-medium">
          What it may do
          <select className="af-input font-normal" value={mode} onChange={(e) => setMode(e.target.value as ChatMode)}>
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="schedule-folder" className="font-medium">
          Folder (optional)
        </label>
        <FolderField id="schedule-folder" value={folder} onChange={setFolder} onCheck={setCheck} showGit={false} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AccountSelect name="this schedule" accounts={accounts} value={choice} onChange={setPicked} />
        <button type="submit" className="af-btn af-btn-primary" disabled={!ready || add.isPending}>
          Save the schedule
        </button>
      </div>
      <Problem error={add.error} />
    </form>
  );
}
