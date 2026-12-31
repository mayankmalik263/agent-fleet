"use client";
import { CalendarClock, FolderClosed, House, Moon, Plus, Settings, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { FormationMark } from "@/components/brand/FormationMark";
import { BrandMark } from "@/components/workbench/BrandMark";
import { DotChart } from "@/components/workbench/DotChart";
import { Meter } from "@/components/workbench/Meter";
import { Working } from "@/components/workbench/Page";
import { useRuns } from "@/hooks/queries";
import { useTheme } from "@/hooks/useTheme";
import { useAccounts, useChats, useNowWorking, useProjects, useUsage } from "@/hooks/workbench";
import { RUN_TERMINAL } from "@/lib/types";
import { STATUS_TEXT, tokens, weekOf } from "@/lib/workbench";

function Group({ href, title, hotkey, active, children }: { href: string; title: string; hotkey: string; active: boolean; children?: ReactNode }) {
  return (
    <section aria-label={title}>
      <Link href={href} aria-current={active ? "page" : undefined} className="flex items-center justify-between rounded-lg px-2.5 py-1 text-[12px] font-medium hover:text-fg">
        <span className={active ? "text-primary" : "text-fg-3"}>{title}</span>
        <kbd className="af-kbd" aria-hidden>
          {hotkey}
        </kbd>
      </Link>
      {children}
    </section>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <button type="button" className="af-icon-btn" aria-label={`Switch to the ${next} theme`} title={`Switch to the ${next} theme`} onClick={() => setTheme(next)}>
      <Icon aria-hidden size={15} />
    </button>
  );
}

/** Small screens: the same places as one line of links. */
const PLACES = [
  { href: "/", label: "Home" },
  { href: "/chats", label: "Chats" },
  { href: "/runs", label: "Team runs" },
  { href: "/accounts", label: "Accounts" },
  { href: "/usage", label: "Usage" },
  { href: "/projects", label: "Projects" },
  { href: "/schedules", label: "Schedules" },
  { href: "/settings", label: "Settings" },
];

export function Sidebar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const run = search.get("run");
  const home = pathname === "/" && !run;
  const chats = useChats().data ?? [];
  const runs = useRuns({ limit: 4, sort: "-created_at" }).data?.items ?? [];
  const usage = useUsage(7).data;
  const accounts = useAccounts().data?.accounts ?? [];
  const projects = useProjects().data ?? [];
  const now = useNowWorking().data;
  const waitingRuns = new Set(now?.for_you.filter((f) => f.kind === "run").map((f) => f.id));

  return (
    <>
      <nav aria-label="Main" className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line-soft px-3 py-2 lg:hidden">
        <FormationMark size={22} className="mr-1 shrink-0" />
        {PLACES.map((p) => (
          <Link key={p.href} href={p.href} aria-current={(p.href === "/" ? home : pathname === p.href) ? "page" : undefined} className="af-row shrink-0">
            {p.label}
          </Link>
        ))}
      </nav>
      <nav aria-label="Workspace" className="hidden h-screen w-[272px] shrink-0 flex-col border-r border-line-soft lg:flex">
        <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
          <FormationMark size={24} className="shrink-0" />
          <span className="text-[16px] font-semibold tracking-tight">Agent Fleet</span>
          <span className="ml-auto">
            <ThemeToggle />
          </span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-2.5 pb-4">
          <Link href="/" className="af-row" aria-current={home ? "page" : undefined}>
            <House aria-hidden size={16} className="text-fg-3" /> Home
          </Link>
          <Group href="/chats" title="Chats" hotkey="c" active={pathname === "/chats"}>
            <Link href="/" className="af-row">
              <Plus aria-hidden size={16} className="text-primary" /> New chat
            </Link>
            {chats.slice(0, 5).map((c) => (
              <Link key={c.id} href={`/chats?chat=${c.id}`} className="af-row" aria-current={search.get("chat") === c.id ? "page" : undefined}>
                <BrandMark engine={c.engine} />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                {c.status === "running" ? <Working label="Answers now" /> : c.for_you ? <span className="h-2 w-2 shrink-0 rounded-full bg-yellow" role="img" aria-label="Waits for you" /> : null}
              </Link>
            ))}
          </Group>
          <Group href="/runs" title="Team runs" hotkey="r" active={pathname === "/runs" || !!run}>
            {runs.map((r) => (
              <Link key={r.id} href={`/?run=${r.id}`} className="af-row" aria-current={run === r.id ? "page" : undefined}>
                <FormationMark size={14} className="shrink-0 text-fg-3" />
                <span className="min-w-0 flex-1 truncate">{r.title}</span>
                {waitingRuns.has(r.id) ? (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-yellow" role="img" aria-label="Waits for you" />
                ) : RUN_TERMINAL.includes(r.status) ? null : (
                  <Working />
                )}
              </Link>
            ))}
          </Group>
          <Group href="/usage" title="Usage" hotkey="s" active={pathname === "/usage"}>
            {usage ? (
              <div className="px-2.5 pt-1">
                <p className="mb-2 text-[13px] text-fg-2">
                  <span className="tabular-nums">{tokens(usage.total)}</span> new tokens this week
                </p>
                {usage.total > 0 ? <DotChart days={usage.days} series={usage.accounts} rows={4} height={30} label="Tokens this week" color="var(--af-primary)" /> : null}
              </div>
            ) : null}
          </Group>
          <Group href="/accounts" title="Accounts" hotkey="a" active={pathname === "/accounts"}>
            {accounts
              .filter((a) => a.enabled)
              .map((a) => {
                const week = weekOf(a);
                return (
                  <Link key={a.id} href="/accounts" className="af-row">
                    <BrandMark engine={a.engine} />
                    <span className="min-w-0 flex-1 truncate">{a.label}</span>
                    {week && a.status !== "signed_out" ? (
                      <>
                        <Meter pct={week.used_pct} engine={a.engine} label={`${a.label}: ${week.label}`} className="w-14" />
                        <span className="w-9 text-right text-[12px] text-fg-3 tabular-nums">{Math.round(week.used_pct)}%</span>
                      </>
                    ) : (
                      <span className="text-[12px] text-fg-3">{STATUS_TEXT[a.status]}</span>
                    )}
                  </Link>
                );
              })}
          </Group>
          <Group href="/projects" title="Projects" hotkey="f" active={pathname === "/projects"}>
            {projects.slice(0, 4).map((p) => (
              <Link key={p.folder} href={`/projects?folder=${encodeURIComponent(p.folder)}`} title={p.folder} className="af-row" aria-current={search.get("folder") === p.folder ? "page" : undefined}>
                <FolderClosed aria-hidden size={15} className="shrink-0 text-yellow" />
                <span className="truncate">{p.name}</span>
              </Link>
            ))}
          </Group>
        </div>
        <div className="flex gap-1 border-t border-line-soft p-2.5">
          <Link href="/schedules" className="af-row flex-1" aria-current={pathname === "/schedules" ? "page" : undefined}>
            <CalendarClock aria-hidden size={15} className="text-fg-3" /> Schedules
          </Link>
          <Link href="/settings" className="af-row flex-1" aria-current={pathname === "/settings" ? "page" : undefined}>
            <Settings aria-hidden size={15} className="text-fg-3" /> Settings
          </Link>
        </div>
      </nav>
    </>
  );
}
