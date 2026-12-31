"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const TABS = [
  { href: "/", label: "Overview" },
  { href: "/network", label: "Network" },
  { href: "/tasks", label: "Tasks" },
  { href: "/messages", label: "Messages" },
  { href: "/agents", label: "Agents" },
];

/** The views of one team run. */
export function RunTabs() {
  const pathname = usePathname();
  const run = useSearchParams().get("run");
  if (!run) return null;
  return (
    <nav aria-label="Views of this run" className="flex max-w-full overflow-x-auto rounded-full bg-panel p-1 text-[13px]">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={`${t.href}?run=${encodeURIComponent(run)}`}
          aria-current={pathname === t.href ? "page" : undefined}
          className={`rounded-full px-3 py-1 whitespace-nowrap ${pathname === t.href ? "bg-panel-3 text-fg" : "text-fg-3 hover:text-fg"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
