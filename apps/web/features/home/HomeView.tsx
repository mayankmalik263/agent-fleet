"use client";
import { Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { firstAccount } from "@/components/workbench/AccountPicker";
import { BrandMark } from "@/components/workbench/BrandMark";
import { Problem, Working } from "@/components/workbench/Page";
import { PromptBox } from "@/components/workbench/PromptBox";
import { useRemembered } from "@/hooks/useRemembered";
import { useAccounts, useChange, useChats, useClock, useNowWorking } from "@/hooks/workbench";
import { ago, wb, type AccountChoice } from "@/lib/workbench";
import { FleetDashboard } from "../dashboard/FleetDashboard";
import { NewRunModal } from "../runs/NewRunModal";

const TRY = [
  "Explain this project to me in simple words",
  "Find the riskiest bug here, and show me before you change anything",
  "Make a small web page that greets people, and tell me how to open it",
];

/** `/` is the home page. `/?run=<id>` shows one team run, so old links keep working. */
export function Home() {
  return useSearchParams().get("run") ? <FleetDashboard /> : <HomeView />;
}

export function HomeView() {
  const router = useRouter();
  const [last, remember] = useRemembered();
  const accounts = useAccounts();
  const list = accounts.data?.accounts ?? [];
  const chats = useChats().data ?? [];
  const forYou = useNowWorking().data?.for_you ?? [];
  const now = useClock();
  const [text, setText] = useState("");
  const [team, setTeam] = useState(false);

  const known = list.find((a) => a.id === last.account_id && a.enabled);
  const choice: AccountChoice = known ? { account_id: known.id, model: last.model ?? "" } : { account_id: firstAccount(list)?.id ?? "", model: "" };
  const mode = last.mode ?? "edit";
  const start = useChange(wb.createChat, (chat) => router.push(`/chats?chat=${chat.id}`));

  return (
    <div className="af-glow flex flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-7 px-5 pt-[clamp(2rem,9vh,6.5rem)] pb-12">
        <header>
          <h1 className="text-[clamp(32px,4.6vw,48px)] leading-[1.06] font-medium tracking-[-0.04em] text-balance">
            What do you want to do? <span className="text-fg-3">Say it, and one of your accounts does it.</span>
          </h1>
        </header>
        <div className="flex flex-col gap-3">
          <PromptBox
            autoFocus
            text={text}
            onText={setText}
            onSend={() => start.mutate({ ...choice, message: text.trim(), folder: last.folder || null, mode })}
            busy={start.isPending}
            accounts={list}
            choice={choice}
            onChoice={(c) => remember({ account_id: c.account_id, model: c.model })}
            mode={mode}
            onMode={(m) => remember({ mode: m })}
            folder={last.folder}
            onFolder={(folder) => remember({ folder })}
            label="Your message"
            placeholder="For example: add a dark mode to my site"
            sendLabel="Start the chat"
          />
          <Problem error={start.error ?? (accounts.data ? null : accounts.error)} />
          {accounts.data && list.length === 0 ? (
            <p className="text-[14px] text-yellow">
              No account is connected. <Link href="/accounts" className="underline underline-offset-4">Connect one</Link> first.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-fg-3">
            <button type="button" className="af-btn" onClick={() => setTeam(true)}>
              <Users aria-hidden size={14} className="text-primary" /> Give it to a team
            </button>
            <span>One agent plans, you approve the plan, then the agents build together.</span>
          </div>
        </div>
        {forYou.length ? (
          <section aria-label="For you" className="af-card p-2" data-tone="you">
            <h2 className="px-3 pt-2 pb-1 text-[13px] font-medium text-yellow">Needs you</h2>
            {forYou.slice(0, 4).map((f) => (
              <Link key={f.id} href={f.kind === "chat" ? `/chats?chat=${f.id}` : `/?run=${f.id}`} className="af-row">
                <span className="min-w-0 flex-1 truncate text-fg">{f.title}</span>
                <span className="text-fg-3">{f.why}</span>
              </Link>
            ))}
          </section>
        ) : null}
        <div className="grid gap-5 md:grid-cols-2">
          <section aria-label="Try one of these" className="af-card p-2">
            <h2 className="px-3 pt-2 pb-1 text-[13px] font-medium text-fg-3">Try one of these</h2>
            {TRY.map((t) => (
              <button key={t} type="button" className="af-row w-full" onClick={() => setText(t)}>
                {t}
              </button>
            ))}
          </section>
          <section aria-label="Go on with" className="af-card p-2">
            <h2 className="px-3 pt-2 pb-1 text-[13px] font-medium text-fg-3">Go on with</h2>
            {chats.slice(0, 5).map((c) => (
              <Link key={c.id} href={`/chats?chat=${c.id}`} className="af-row">
                <BrandMark engine={c.engine} />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-[12px] text-fg-3">{c.status === "running" ? <Working label="Answers now" /> : ago(c.updated_at, now)}</span>
              </Link>
            ))}
            {chats.length === 0 ? <p className="px-3 py-2 text-[13px] text-fg-3">Your chats come here.</p> : null}
          </section>
        </div>
      </div>
      <NewRunModal
        open={team}
        initial={{ description: text, folder: last.folder ?? "" }}
        onClose={() => setTeam(false)}
        onCreated={(run) => router.push(`/?run=${run.id}`)}
      />
    </div>
  );
}
