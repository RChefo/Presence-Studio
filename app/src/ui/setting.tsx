import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A setting whose control is not a switch. */
export function SettingRow({ label, hint, children, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  const Label = htmlFor ? "label" : "span";
  return (
    <div className="flex items-start gap-6 py-2.5 tight:flex-wrap tight:gap-x-4 tight:gap-y-2">
      <div className="me-auto min-w-0">
        <Label htmlFor={htmlFor} className="font-medium">
          {label}
        </Label>
        {hint && <p className="max-w-[56ch] text-sm text-pretty text-ink-2">{hint}</p>}
      </div>
      <div className="flex max-w-full shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function Group({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("mb-7", className)}>
      {title && <h2 className="wide mb-1 text-md font-bold">{title}</h2>}
      <div className="divide-y divide-rule">{children}</div>
    </section>
  );
}
