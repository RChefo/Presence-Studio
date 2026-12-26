import { Switch as Base } from "@base-ui/react/switch";
import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";

export function Switch(props: Base.Root.Props) {
  return (
    <Base.Root
      {...props}
      className={cn(
        "group relative h-6 w-9 shrink-0 rounded-md disabled:opacity-50 data-disabled:opacity-50",
        "before:absolute before:inset-x-0 before:inset-y-[3px] before:rounded-md before:bg-well before:shadow-[inset_0_0_0_1px_var(--edge)]",
        "hover:before:shadow-[inset_0_0_0_1px_var(--ink)] data-checked:before:bg-ink data-checked:before:shadow-none",
        props.className as string,
      )}
    >
      <Base.Thumb className="absolute inset-y-1.5 start-[3px] w-3.5 rounded-sm bg-edge transition-transform ease-out data-checked:translate-x-4 data-checked:bg-glass rtl:data-checked:-translate-x-4" />
    </Base.Root>
  );
}

/** A setting: name and explanation on one side, the switch on the other. */
export function SwitchRow({ label, hint, checked, onChange, disabled, children }: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-6 py-2.5 tight:gap-4">
      <div className="me-auto min-w-0">
        <span id={id} className="font-medium">
          {label}
        </span>
        {hint && (
          <p id={`${id}-hint`} className="max-w-[56ch] text-sm text-ink-2">
            {hint}
          </p>
        )}
        {children}
      </div>
      <Switch aria-labelledby={id} aria-describedby={hint ? `${id}-hint` : undefined} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}
