import type { ReactNode } from "react";
import { errorMessage } from "@/lib/api";

/** The frame of a workspace page: a large two-tone heading and the content. */
export function WorkPage({ title, soft, text, actions, children }: { title: string; soft?: string; text?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-5 py-8 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-medium tracking-[-0.03em] text-balance">
            {title} {soft ? <span className="text-fg-3">{soft}</span> : null}
          </h1>
          {text ? <p className="mt-1.5 max-w-[62ch] text-[14px] text-fg-3">{text}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </div>
  );
}

export function Card({
  title,
  aside,
  tone,
  children,
  className = "",
}: {
  title?: string;
  aside?: ReactNode;
  tone?: "you";
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`af-card p-5 ${className}`} data-tone={tone} aria-label={title}>
      {title || aside ? (
        <header className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          {title ? <h2 className={`text-[15px] font-semibold ${tone === "you" ? "text-yellow" : ""}`}>{title}</h2> : <span />}
          {aside ? <div className="text-[13px] text-fg-3">{aside}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function Problem({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-[13px] text-red">
      {errorMessage(error)}
    </p>
  );
}

export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <p role="status" className="py-10 text-center text-[13px] text-fg-3">
      {text}
    </p>
  );
}

export function Working({ label = "Working" }: { label?: string }) {
  return (
    <span className="af-dots" role="img" aria-label={label}>
      <i />
      <i />
      <i />
    </span>
  );
}
