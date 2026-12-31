"use client";
import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { BrandMark } from "@/components/workbench/BrandMark";
import { useRuns } from "@/hooks/queries";
import { useAccounts, useChats, useNowWorking, useProjects } from "@/hooks/workbench";
import { wb } from "@/lib/workbench";

const KEYS: { key: string; text: string; href?: string }[] = [
  { key: "t", text: "New chat", href: "/" },
  { key: "c", text: "Chats", href: "/chats" },
  { key: "r", text: "Team runs", href: "/runs" },
  { key: "w", text: "Who is doing what", href: "/now" },
  { key: "s", text: "Usage", href: "/usage" },
  { key: "a", text: "Accounts", href: "/accounts" },
  { key: "f", text: "Projects", href: "/projects" },
  { key: "d", text: "Schedules", href: "/schedules" },
  { key: ",", text: "Settings", href: "/settings" },
];
const MORE_PLACES = [
  { text: "Agent network of the run", href: "/network" },
  { text: "Tasks of the run", href: "/tasks" },
  { text: "Messages of the run", href: "/messages" },
  { text: "Agents of the run", href: "/agents" },
  { text: "Providers and runner", href: "/providers" },
];

function typing(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.closest("[role=dialog]"));
}

interface Hit {
  id: string;
  text: string;
  detail: string;
  href: string;
  engine?: string;
}

function Finder({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const chats = useChats().data;
  const runs = useRuns({ limit: 50, sort: "-created_at" }).data?.items;
  const accounts = useAccounts().data?.accounts;
  const projects = useProjects().data;
  const hits = useMemo(() => {
    const all: Hit[] = [
      ...KEYS.map((k) => ({ id: `k${k.key}`, text: k.text, detail: "Page", href: k.href ?? "/" })),
      ...(chats ?? []).map((c) => ({ id: c.id, text: c.title, detail: "Chat", href: `/chats?chat=${c.id}`, engine: c.engine })),
      ...(runs ?? []).map((r) => ({ id: r.id, text: r.title, detail: "Team run", href: `/?run=${r.id}` })),
      ...(projects ?? []).map((p) => ({ id: p.folder, text: p.name, detail: "Project", href: `/projects?folder=${encodeURIComponent(p.folder)}` })),
      ...(accounts ?? []).map((a) => ({ id: a.id, text: a.label, detail: "Account", href: "/accounts", engine: a.engine })),
      ...MORE_PLACES.map((p) => ({ id: p.href, text: p.text, detail: "Page", href: p.href })),
    ];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((h) => words.every((w) => `${h.text} ${h.detail}`.toLowerCase().includes(w))).slice(0, 40);
  }, [query, chats, runs, projects, accounts]);
  const chosen = Math.min(at, Math.max(0, hits.length - 1));

  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    onClose();
    router.push(hit.href);
  };
  return (
    <Modal open onClose={onClose} title="Find" width={560}>
      <input
        data-autofocus
        role="combobox"
        aria-expanded
        aria-controls="finder-list"
        aria-activedescendant={hits[chosen] ? `finder-${chosen}` : undefined}
        aria-label="Find a chat, a run, a project or a page"
        className="af-input w-full"
        placeholder="A chat, a run, a project or a page"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            go(hits[chosen]);
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next = Math.min(hits.length - 1, Math.max(0, chosen + (e.key === "ArrowDown" ? 1 : -1)));
            setAt(next);
            list.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
          }
        }}
      />
      <ul id="finder-list" ref={list} role="listbox" aria-label="Results" className="mt-3 h-[340px] overflow-y-auto">
        {hits.map((h, i) => (
          <li
            key={h.id}
            id={`finder-${i}`}
            role="option"
            aria-selected={i === chosen}
            className={`af-row cursor-pointer ${i === chosen ? "bg-panel-2 text-fg" : ""}`}
            onClick={() => go(h)}
            onMouseMove={() => setAt(i)}
          >
            {h.engine ? <BrandMark engine={h.engine} /> : null}
            <span className="min-w-0 flex-1 truncate">{h.text}</span>
            <span className="text-[12px] text-fg-3">{h.detail}</span>
          </li>
        ))}
        {hits.length === 0 ? <li className="px-3 py-8 text-center text-[13px] text-fg-3">Nothing has this name.</li> : null}
      </ul>
    </Modal>
  );
}

/** The top line: who works now, what waits for you, and the finder. It also holds the keyboard shortcuts. */
export function TopBar() {
  const router = useRouter();
  const now = useNowWorking();
  const [open, setOpen] = useState<"find" | "keys" | null>(null);
  const seeded = useRef(false);
  const accounts = useAccounts();

  // The first time, add the sign-ins that the tools on this computer already have.
  useEffect(() => {
    if (seeded.current || !accounts.data) return;
    seeded.current = true;
    void wb.seed().then((d) => {
      if (d.accounts.length !== accounts.data.accounts.length) void accounts.refetch();
    }, () => undefined);
  }, [accounts]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen("find");
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || e.defaultPrevented) return;
      if (e.key === "?") return setOpen("keys");
      const place = KEYS.find((k) => k.key === e.key);
      if (place?.href) {
        e.preventDefault(); // else the letter lands in the prompt box of the next page
        router.push(place.href);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const working = now.data?.at_work ?? 0;
  const forYou = now.data?.for_you.length ?? 0;
  return (
    <div className="flex shrink-0 items-center justify-end gap-2 px-4 py-3">
      {now.isError ? (
        <span role="alert" className="mr-auto text-[13px] text-red">
          Agent Fleet does not answer. Start it with <code className="af-mono">pnpm dev</code>.
        </span>
      ) : null}
      <Link href="/now" className="af-chip hover:text-fg">
        <span aria-hidden className={`h-2 w-2 rounded-full ${working ? "af-pulse bg-green" : "bg-panel-3"}`} />
        <span className="tabular-nums">{working}</span> at work
      </Link>
      {forYou ? (
        <Link href="/now" className="af-chip border-yellow/40 text-yellow">
          <span aria-hidden className="h-2 w-2 rounded-full bg-yellow" />
          <span className="tabular-nums">{forYou}</span> for you
        </Link>
      ) : null}
      <button type="button" className="af-chip hover:text-fg" onClick={() => setOpen("find")}>
        <Search aria-hidden size={13} /> Find <kbd className="af-kbd max-sm:hidden!">Ctrl K</kbd>
      </button>
      <button type="button" className="af-chip hover:text-fg" aria-label="Keyboard shortcuts" onClick={() => setOpen("keys")}>
        ?
      </button>
      {open === "find" ? <Finder onClose={() => setOpen(null)} /> : null}
      <Modal open={open === "keys"} onClose={() => setOpen(null)} title="Keyboard shortcuts" description="They work when you do not type in a field." width={420}>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-[14px]">
          {[{ key: "Ctrl K", text: "Find anything" }, ...KEYS, { key: "?", text: "This list" }, { key: "Enter", text: "Send the message" }, { key: "Shift Enter", text: "A new line in the message" }].map((k) => (
            <div key={k.key} className="contents">
              <dt>
                <kbd className="af-kbd">{k.key}</kbd>
              </dt>
              <dd className="text-fg-2">{k.text}</dd>
            </div>
          ))}
        </dl>
      </Modal>
    </div>
  );
}
