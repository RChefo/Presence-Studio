import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Picks one value out of a few that are all visible. */
export function Segmented<T extends string>({ label, value, onChange, options, className }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode }[];
  className?: string;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      data-surface=""
      className={cn("grid auto-cols-fr grid-flow-col rounded-md bg-well p-0.5", className)}
    >
      {options.map((o) => (
        <Radio.Root
          key={o.value}
          value={o.value}
          className={cn(
            "grid h-6 min-w-0 place-items-center truncate rounded-sm px-2 text-sm font-medium text-ink-2 hover:text-ink",
            "data-checked:bg-key data-checked:font-semibold data-checked:text-ink data-checked:shadow-[inset_0_0_0_1px_var(--edge)] light:data-checked:bg-act light:data-checked:text-act-ink light:data-checked:shadow-none",
          )}
        >
          {o.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
