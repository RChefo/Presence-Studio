import { Select as Base } from "@base-ui/react/select";
import { CaretDownIcon, CheckIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { button } from "./button";
import { menuItem, menuPopup } from "./menu";

export interface Option<T> {
  value: T;
  label: string;
  /** Shown before the label. */
  icon?: ReactNode;
}

export function Select<T extends string>({ label, value, onChange, options, placeholder, className, id, invalid, describedBy }: {
  label?: string;
  value: T | null;
  onChange: (value: T) => void;
  options: Option<T>[];
  placeholder?: string;
  className?: string;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Base.Root value={value} onValueChange={(v) => v !== null && onChange(v as T)} items={options}>
      <Base.Trigger id={id} aria-label={label} aria-describedby={describedBy} aria-invalid={invalid || undefined} data-invalid={invalid || undefined} data-surface="" className={cn(button(), "max-w-full justify-between gap-3 text-start", className)}>
        <span className="flex min-w-0 items-center gap-1.5 [&>span]:truncate">
          {current?.icon}
          <span className={cn(!current && "text-ink-3")}>{current?.label ?? placeholder}</span>
        </span>
        <CaretDownIcon weight="bold" className="size-3! shrink-0 data-popup-open:rotate-180" />
      </Base.Trigger>
      <Base.Portal>
        <Base.Positioner sideOffset={4} collisionPadding={8} alignItemWithTrigger={false} className="z-50">
          <Base.Popup className={cn(menuPopup, "max-h-(--room-y) max-w-(--room-x) min-w-[calc(var(--anchor-width)/var(--zoom))]")}>
            <Base.List>
              {options.map((o) => (
                <Base.Item key={o.value} value={o.value} className={menuItem}>
                  {o.icon}
                  <Base.ItemText className="truncate">{o.label}</Base.ItemText>
                  <Base.ItemIndicator className="ms-auto ps-2 text-act">
                    <CheckIcon weight="bold" />
                  </Base.ItemIndicator>
                </Base.Item>
              ))}
            </Base.List>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
