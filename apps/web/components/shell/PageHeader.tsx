import type { ReactNode } from "react";

interface PageHeaderProps {
  label: string;
  title: string;
  description?: string;
  children?: ReactNode;
}

/** Header of the pages with tables and settings. */
export function PageHeader({ label, title, description, children }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 px-5 pt-5 pb-4">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-tight font-medium tracking-[-0.03em]">
          {title}. <span className="text-fg-3">{label}.</span>
        </h1>
        {description ? <p className="mt-1 max-w-[70ch] text-[14px] text-fg-3">{description}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  );
}
