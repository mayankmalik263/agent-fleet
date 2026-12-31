"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/workbench/BrandMark";
import { Card, Loading, Problem, Working, WorkPage } from "@/components/workbench/Page";
import { useChats, useClock, useNowWorking } from "@/hooks/workbench";
import { ago, folderName, type NowItem } from "@/lib/workbench";

const linkOf = (kind: string, id: string) => (kind === "chat" ? `/chats?chat=${id}` : kind === "run" ? `/?run=${id}` : null);

function Line({ item, now }: { item: NowItem; now: number }) {
  const href = linkOf(item.kind, item.id);
  const inside: ReactNode = (
    <>
      <BrandMark engine={item.engine} size={18} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] text-fg">{item.title}</span>
        <span className="block truncate text-[12px] text-fg-3">
          {[item.account, item.agents?.length ? `at work: ${item.agents.join(", ")}` : null, item.kind === "session" ? "opened outside Agent Fleet" : null].filter(Boolean).join(" · ")}
        </span>
      </span>
      {item.status === "working" ? <Working /> : <span className="text-[12px] text-fg-3">{item.status === "waiting" ? "Waits" : "Open, quiet"}</span>}
      <span className="w-24 shrink-0 text-right text-[12px] text-fg-3">
        <span className="block truncate">{item.project}</span>
        {ago(item.since, now)}
      </span>
    </>
  );
  return href ? (
    <Link href={href} className="af-row min-h-14">
      {inside}
    </Link>
  ) : (
    <div className="af-row min-h-14">{inside}</div>
  );
}

/** Every agent on this computer: chats, team runs and Claude Code sessions that you opened yourself. */
export function NowView() {
  const work = useNowWorking();
  const chats = useChats().data ?? [];
  const now = useClock(5_000);
  const items = work.data?.items ?? [];
  const forYou = work.data?.for_you ?? [];
  const busy = items.filter((i) => i.status === "working");
  const quiet = items.filter((i) => i.status !== "working");
  const waiting = new Set(forYou.map((f) => f.id));
  const lately = chats.filter((c) => c.status === "done" && !waiting.has(c.id)).slice(0, 6);
  return (
    <WorkPage title="Who is doing what." soft="Every agent, in your chats and your team runs.">
      <Problem error={work.error} />
      {work.isPending ? <Loading /> : null}
      {forYou.length ? (
        <Card title={`Needs you, ${forYou.length}`} tone="you">
          {forYou.map((f) => (
            <Link key={f.id} href={linkOf(f.kind, f.id) ?? "/"} className="af-row min-h-12">
              <span className="min-w-0 flex-1 truncate text-[14px] text-fg">{f.title}</span>
              <span className="text-yellow">{f.why}</span>
            </Link>
          ))}
        </Card>
      ) : null}
      {work.data ? (
        <Card title={`At work, ${busy.length}`}>
          {busy.length ? busy.map((i) => <Line key={i.id} item={i} now={now} />) : <p className="text-[13px] text-fg-3">Nobody works now.</p>}
        </Card>
      ) : null}
      {quiet.length ? (
        <Card title={`Open or waiting, ${quiet.length}`}>
          {quiet.map((i) => (
            <Line key={i.id} item={i} now={now} />
          ))}
        </Card>
      ) : null}
      {lately.length ? (
        <Card title="Finished lately">
          {lately.map((c) => (
            <Link key={c.id} href={`/chats?chat=${c.id}`} className="af-row min-h-12">
              <BrandMark engine={c.engine} size={18} />
              <span className="min-w-0 flex-1 truncate text-[14px] text-fg">{c.title}</span>
              <span className="text-[12px] text-fg-3">
                {folderName(c.folder)} {ago(c.updated_at, now)}
              </span>
            </Link>
          ))}
        </Card>
      ) : null}
    </WorkPage>
  );
}
