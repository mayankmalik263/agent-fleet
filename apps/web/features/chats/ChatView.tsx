"use client";
import { Archive, ArchiveRestore, ChevronRight, FolderClosed, Square, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/ui/Markdown";
import { firstAccount } from "@/components/workbench/AccountPicker";
import { BrandMark } from "@/components/workbench/BrandMark";
import { Loading, Problem, Working } from "@/components/workbench/Page";
import { PromptBox } from "@/components/workbench/PromptBox";
import { useAccounts, useChange, useChat } from "@/hooks/workbench";
import { durationMs, formatDuration } from "@/lib/format";
import { folderName, fullest, tokens, wb, type AccountChoice, type AccountRead, type ChatItem, type ChatMode, type ChatTurn } from "@/lib/workbench";

type Part = { kind: "text"; text: string; writing?: boolean } | { kind: "steps"; items: ChatItem[] };

/** Texts stay as they are; tool steps that follow each other become one group. */
export function groupItems(items: ChatItem[]): Part[] {
  const parts: Part[] = [];
  for (const item of items) {
    const last = parts.at(-1);
    if (item.kind === "text") parts.push({ kind: "text", text: item.text ?? "", writing: item.writing });
    else if (last?.kind === "steps") last.items.push(item);
    else parts.push({ kind: "steps", items: [item] });
  }
  return parts;
}

/** A path below the folder of the chat, without the folder. */
export function shortPath(detail: string, folder: string | null): string {
  if (!folder) return detail;
  const flat = (t: string) => t.replaceAll("\\", "/").toLowerCase();
  const base = `${flat(folder).replace(/\/$/, "")}/`;
  return flat(detail).startsWith(base) ? detail.slice(base.length) : detail;
}

function Steps({ items, live, folder }: { items: ChatItem[]; live: boolean; folder: string | null }) {
  const [open, setOpen] = useState(false);
  const last = items[items.length - 1];
  const failed = items.filter((i) => i.status === "failed").length;
  const line = (i: ChatItem) => (
    <>
      <span className="text-fg-2">{i.tool}</span> <span className="af-mono text-fg-3">{shortPath(i.detail ?? "", folder)}</span>
    </>
  );
  return (
    <div className="my-2 text-[13px]">
      <button type="button" aria-expanded={open} className="flex max-w-full items-center gap-2 rounded-full bg-panel px-3 py-1.5 text-left" onClick={() => setOpen((v) => !v)}>
        <ChevronRight aria-hidden size={13} className={`shrink-0 text-fg-3 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="shrink-0 text-fg-3 tabular-nums">
          {items.length} {items.length === 1 ? "step" : "steps"}
          {failed ? `, ${failed} failed` : ""}
        </span>
        {!open ? <span className="min-w-0 truncate">{line(last)}</span> : null}
        {live ? <Working /> : null}
      </button>
      {open ? (
        <ol className="mt-2 ml-4 flex flex-col gap-1 border-l border-line-soft pl-4">
          {items.map((i, n) => (
            <li key={n} className={`break-words ${i.status === "failed" ? "text-red" : ""}`}>
              {line(i)}
              {i.status === "failed" ? " (failed)" : ""}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function LimitCard({ chatId, turn, accounts }: { chatId: string; turn: ChatTurn; accounts: AccountRead[] }) {
  const room = accounts.filter((a) => a.enabled && a.status === "ready" && a.id !== turn.account_id);
  const goOn = useChange((choice: AccountChoice) => wb.goOn(chatId, turn.id, choice));
  return (
    <section aria-label="No room left" className="af-card mt-3 p-4" data-tone="you">
      <h3 className="font-semibold text-yellow">{turn.account_label} has no room left. Which account goes on?</h3>
      <p className="mt-1 text-[13px] text-fg-3">The next account gets this chat and works in the same folder. Nothing moves until you choose.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {room.map((a) => {
          const limit = fullest(a);
          return (
            <button key={a.id} type="button" className="af-btn" disabled={goOn.isPending} onClick={() => goOn.mutate({ account_id: a.id, model: "" })}>
              <BrandMark engine={a.engine} /> {a.label}
              {limit ? <span className="text-fg-3 tabular-nums">{Math.round(limit.used_pct)}% used</span> : null}
            </button>
          );
        })}
        {turn.account_id ? (
          <button type="button" className="af-btn" disabled={goOn.isPending} onClick={() => goOn.mutate({ account_id: turn.account_id ?? "", model: turn.model })}>
            Try {turn.account_label} again
          </button>
        ) : null}
      </div>
      <Problem error={goOn.error} />
    </section>
  );
}

function Denied({ chatId, turn }: { chatId: string; turn: ChatTurn }) {
  const allow = useChange((rule: string) => wb.allow(chatId, turn.id, rule));
  return (
    <section aria-label="Refused commands" className="af-card mt-3 p-4" data-tone="you">
      <h3 className="font-semibold text-yellow">{turn.denied_json.length === 1 ? "One command was refused" : `${turn.denied_json.length} commands were refused`}</h3>
      <ul className="mt-2 flex flex-col gap-2">
        {turn.denied_json.map((d, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <code className="af-mono min-w-0 flex-1 rounded-lg bg-in px-2.5 py-1.5 break-all">
              {d.tool}: {d.detail}
            </code>
            {d.rule ? (
              <button type="button" className="af-btn" disabled={allow.isPending} onClick={() => allow.mutate(d.rule ?? "")}>
                Allow it and go on
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <Problem error={allow.error} />
    </section>
  );
}

function Turn({ chatId, turn, last, accounts, folder }: { folder: string | null; chatId: string; turn: ChatTurn; last: boolean; accounts: AccountRead[] }) {
  const live = turn.status === "running";
  const parts = groupItems(turn.items_json);
  const hasText = parts.some((p) => p.kind === "text");
  const takeBack = useChange(() => wb.takeBack(chatId, turn.id));
  const took = durationMs(turn.started_at, turn.completed_at);
  return (
    <article className="flex flex-col gap-4" aria-label={`Message ${turn.position}`}>
      <div className="ml-auto max-w-[85%] rounded-3xl bg-panel-2 px-5 py-3 text-[15px] break-words whitespace-pre-wrap">{turn.message}</div>
      {turn.status === "queued" ? (
        <div className="ml-auto flex items-center gap-2 text-[13px] text-fg-3">
          Waits for its turn
          <button type="button" className="af-btn" disabled={takeBack.isPending} onClick={() => takeBack.mutate()}>
            <Undo2 aria-hidden size={13} /> Take it back
          </button>
        </div>
      ) : (
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-[13px] text-fg-3">
            <BrandMark engine={turn.engine} />
            <span className="font-medium text-fg-2">{turn.account_label}</span>
            {turn.model ? <span>{turn.model}</span> : null}
            {turn.handed_over ? <span className="af-chip">Took over the chat</span> : null}
            {live ? <Working label="Answers now" /> : null}
          </div>
          <div aria-live={live ? "polite" : undefined} aria-busy={live}>
            {parts.map((p, i) =>
              p.kind === "text" ? (
                <Markdown key={i} text={p.text} className="text-[15px] leading-relaxed" />
              ) : (
                <Steps key={i} folder={folder} items={p.items} live={live && i === parts.length - 1} />
              ),
            )}
            {!hasText && turn.answer ? <Markdown text={turn.answer} className="text-[15px] leading-relaxed" /> : null}
          </div>
          {turn.status === "limit" && last ? <LimitCard chatId={chatId} turn={turn} accounts={accounts} /> : null}
          {turn.status === "failed" ? (
            <p role="alert" className="mt-2 text-[14px] text-red">
              {turn.error ?? "It did not finish."}
            </p>
          ) : null}
          {turn.status === "stopped" ? <p className="mt-2 text-[13px] text-fg-3">You stopped it. The files it already changed stay changed.</p> : null}
          {turn.denied_json.length && last && !live ? <Denied chatId={chatId} turn={turn} /> : null}
          {!live && turn.input_tokens + turn.output_tokens > 0 ? (
            <p className="mt-2 text-[12px] text-fg-3 tabular-nums">
              {tokens(turn.input_tokens + turn.output_tokens)} tokens{took !== null ? `, ${formatDuration(took)}` : ""}
            </p>
          ) : null}
        </div>
      )}
    </article>
  );
}

/** One chat: the messages, the steps of the agent, and the box for the next message. */
export function ChatView({ id }: { id: string }) {
  const router = useRouter();
  const chat = useChat(id);
  const accounts = useAccounts().data?.accounts ?? [];
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<AccountChoice | null>(null);
  const [pickedMode, setMode] = useState<ChatMode | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const send = useChange(
    (body: AccountChoice & { message: string; mode: ChatMode }) => wb.send(id, body),
    () => {
      setText("");
      follow.current = true;
    },
  );
  const stop = useChange(() => wb.stopChat(id));
  const seen = useChange(() => wb.updateChat(id, { seen: true }));
  const archive = useChange(
    (archived: boolean) => wb.updateChat(id, { archived }),
    (_, archived) => archived && router.push("/chats"),
  );

  const data = chat.data;
  const turns = data?.turns ?? [];
  const lastTurn = turns.findLast((t) => t.status !== "queued");
  const running = lastTurn?.status === "running";
  const signature = `${turns.length}:${lastTurn?.items_json.length ?? 0}:${lastTurn?.items_json.at(-1)?.text?.length ?? 0}:${lastTurn?.status ?? ""}`;
  useEffect(() => {
    if (follow.current) end.current?.scrollIntoView?.({ block: "end" });
  }, [signature]);
  const unseen = data?.for_you === true && data.status !== "limit";
  const markSeen = seen.mutate;
  useEffect(() => {
    if (unseen && document.visibilityState === "visible") markSeen(undefined);
  }, [unseen, markSeen]);

  if (chat.error && !data) return <div className="p-8"><Problem error={chat.error} /></div>;
  if (!data) return <Loading text="Loading the chat…" />;
  const own: AccountChoice = { account_id: data.account_id ?? firstAccount(accounts)?.id ?? "", model: data.model };
  const choice = picked ?? own;
  const mode = pickedMode ?? data.mode;
  const next = accounts.find((a) => a.id === choice.account_id);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line-soft px-5 pb-3">
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-tight">{data.title}</h1>
        {data.folder ? (
          <span className="af-chip" title={data.folder}>
            <FolderClosed aria-hidden size={13} className="text-yellow" /> {folderName(data.folder)}
          </span>
        ) : null}
        {running ? (
          <button type="button" className="af-btn af-btn-stop" disabled={stop.isPending} onClick={() => stop.mutate(undefined)}>
            <Square aria-hidden size={12} /> {stop.isPending ? "Stopping…" : "Stop"}
          </button>
        ) : (
          <button type="button" className="af-btn" disabled={archive.isPending} onClick={() => archive.mutate(!data.archived)}>
            {data.archived ? <ArchiveRestore aria-hidden size={14} /> : <Archive aria-hidden size={14} />} {data.archived ? "Take out of the archive" : "Archive"}
          </button>
        )}
      </header>
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
      >
        <div className="mx-auto flex max-w-[820px] flex-col gap-8 px-5 py-6">
          {turns.map((t) => (
            <Turn key={t.id} folder={data.folder} chatId={id} turn={t} last={t.id === lastTurn?.id} accounts={accounts} />
          ))}
          <div ref={end} />
        </div>
      </div>
      <div className="mx-auto w-full max-w-[820px] px-5 pb-5">
        <Problem error={send.error ?? stop.error ?? archive.error} />
        {picked && next && data.account_id && picked.account_id !== data.account_id ? (
          <p className="mb-2 text-[13px] text-fg-3">
            {next.label} did not see this chat. It gets the earlier messages with your next one.
          </p>
        ) : null}
        <PromptBox
          up
          rows={1}
          text={text}
          onText={setText}
          onSend={() => send.mutate({ ...choice, message: text.trim(), mode })}
          busy={send.isPending}
          accounts={accounts}
          choice={choice}
          onChoice={setPicked}
          mode={mode}
          onMode={setMode}
          label="Your next message"
          placeholder={running ? "Write the next message. It waits for its turn." : "Write the next message"}
          sendLabel="Send"
        />
      </div>
    </div>
  );
}

