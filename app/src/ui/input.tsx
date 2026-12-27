import { WarningIcon } from "@phosphor-icons/react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export const inputClass =
  "h-8 w-full min-w-0 rounded-md border border-edge bg-well px-[9px] text-md text-ink " +
  "placeholder:text-ink-3 placeholder:opacity-100 hover:border-ink " +
  "focus:outline-2 focus:-outline-offset-1 focus:outline-focus " +
  "aria-invalid:border-bad aria-invalid:shadow-[inset_0_0_0_1px_var(--bad)] " +
  "disabled:border-dashed disabled:bg-transparent disabled:text-ink-3";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-surface="" autoComplete="off" spellCheck={false} className={cn(inputClass, className)} {...props} />;
}

export function Problem({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-sm font-medium text-bad">
      <WarningIcon weight="bold" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

export function Hint({ id, children, className }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <p id={id} className={cn("text-xs text-ink-3", className)}>
      {children}
    </p>
  );
}

/** Label above a control. */
export function Field({ label, htmlFor, children, hint, problem, className }: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  hint?: ReactNode;
  problem?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid min-w-0 content-start gap-1", className)}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-medium text-ink-2">
          {label}
        </label>
      ) : (
        <span className="text-sm font-medium text-ink-2">{label}</span>
      )}
      {children}
      {hint && <Hint id={htmlFor && `${htmlFor}-hint`}>{hint}</Hint>}
      {problem && <Problem id={htmlFor && `${htmlFor}-problem`}>{problem}</Problem>}
    </div>
  );
}
