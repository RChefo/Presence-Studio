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
      className={cn("grid auto-cols-fr grid-flow-col gap-0.5 rounded-md bg-well p-[3px]", className)}
    >
      {options.map((o) => (
        <Radio.Root
          key={o.value}
          value={o.value}
          className={cn(
            "grid min-h-[26px] min-w-0 place-items-center truncate rounded-sm px-2 text-sm font-medium text-ink-2 hover:bg-key hover:text-ink",
            "data-checked:bg-ink data-checked:font-semibold data-checked:text-room data-checked:shadow-[0_1px_3px_#190f241a]",
          )}
        >
          {o.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
