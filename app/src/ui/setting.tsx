import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A setting whose control is not a switch. */
export function SettingRow({ label, hint, children, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  const Label = htmlFor ? "label" : "span";
  return (
    <div className="flex items-start gap-6 py-3 tight:flex-wrap tight:gap-x-4 tight:gap-y-2">
      <div className="me-auto min-w-0">
        <Label htmlFor={htmlFor} className="font-semibold">
          {label}
        </Label>
        {hint && <p className="mt-0.5 max-w-[54ch] text-sm text-pretty text-ink-2">{hint}</p>}
      </div>
      <div className="flex max-w-full min-w-0 shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Group({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("mb-7", className)}>
      {title && <h2 className="wide mb-1 text-lg font-bold tracking-tight">{title}</h2>}
      <div className="divide-y divide-rule">{children}</div>
    </section>
  );
}
