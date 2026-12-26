import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="stage flex flex-wrap items-start gap-2 px-6 pt-5 pb-4 tight:px-4 low:pt-3 low:pb-3">
      <div className="me-auto min-w-0">
        <h1 tabIndex={-1} className="wide w-fit rounded-sm text-lg font-bold outline-offset-0">
          {title}
        </h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}
