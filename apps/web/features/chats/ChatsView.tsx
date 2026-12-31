"use client";
import { Archive, Plus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { BrandMark } from "@/components/workbench/BrandMark";
import { Card, Loading, Problem, Working, WorkPage } from "@/components/workbench/Page";
import { useChats, useClock } from "@/hooks/workbench";
import { ago, folderName } from "@/lib/workbench";
import { ChatView } from "./ChatView";

/** `/chats` lists all chats. `/chats?chat=<id>` shows one. */
export function ChatsView() {
  const chat = useSearchParams().get("chat");
  return chat ? <ChatView key={chat} id={chat} /> : <ChatList />;
}

function ChatList() {
  const [archived, setArchived] = useState(false);
  const chats = useChats(archived);
  const now = useClock();
  const words = { limit: "No room left", failed: "Did not finish", stopped: "Stopped" } as Record<string, string>;
  return (
    <WorkPage
      title="Chats."
      soft="One account, one folder, one conversation."
      actions={
        <>
          <button type="button" className="af-btn" aria-pressed={archived} onClick={() => setArchived((v) => !v)}>
            <Archive aria-hidden size={14} /> {archived ? "Show the open ones" : "Show the archive"}
          </button>
          <Link href="/" className="af-btn af-btn-primary">
            <Plus aria-hidden size={14} /> New chat
          </Link>
        </>
      }
    >
      <Problem error={chats.error} />
      {chats.isPending ? <Loading /> : null}
      {chats.data?.length ? (
        <Card className="p-2!">
          {chats.data.map((c) => (
            <Link key={c.id} href={`/chats?chat=${c.id}`} className="af-row min-h-12">
              <BrandMark engine={c.engine} size={18} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] text-fg">{c.title}</span>
                <span className="block truncate text-[12px] text-fg-3">
                  {c.account_label}
                  {c.folder ? ` in ${folderName(c.folder)}` : ""}
                </span>
              </span>
              {c.status === "running" ? <Working label="Answers now" /> : c.for_you ? <span className="text-yellow">{words[c.status] ?? "New answer"}</span> : null}
              <span className="w-24 shrink-0 text-right text-[12px] text-fg-3">{ago(c.updated_at, now)}</span>
            </Link>
          ))}
        </Card>
      ) : chats.data ? (
        <p className="py-10 text-center text-fg-3">{archived ? "The archive is empty." : "No chat yet. Start one on the home page."}</p>
      ) : null}
    </WorkPage>
  );
}
