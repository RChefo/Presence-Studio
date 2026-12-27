import { Switch as Base } from "@base-ui/react/switch";
import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";

export function Switch(props: Base.Root.Props) {
  return (
    <Base.Root
      {...props}
      className={cn(
        "group relative h-6 w-10 shrink-0 rounded-full data-disabled:opacity-60",
        "before:absolute before:inset-x-0 before:inset-y-[1px] before:rounded-full before:bg-well before:shadow-[inset_0_0_0_1px_var(--edge)]",
        "hover:before:shadow-[inset_0_0_0_1px_var(--ink)] data-checked:before:bg-act data-checked:before:shadow-none",
        props.className as string,
      )}
    >
      <Base.Thumb className="absolute inset-y-1 start-[3px] w-4 rounded-full bg-ink-2 transition-transform duration-150 ease-out data-checked:translate-x-[18px] data-checked:bg-act-ink rtl:data-checked:-translate-x-[18px]" />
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
