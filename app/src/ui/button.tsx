import { HourglassSimpleIcon } from "@phosphor-icons/react";
import { type VariantProps, cva } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export const button = cva(
  "relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-semibold whitespace-nowrap " +
    "transition-transform duration-100 ease-out [&_svg]:size-4 [&_svg]:shrink-0 " +
    "active:not-aria-[haspopup]:not-disabled:not-aria-disabled:translate-y-px " +
    "off:bg-transparent off:text-ink-3 off:shadow-[inset_0_0_0_1px_var(--rule)] " +
    "aria-pressed:bg-ink aria-pressed:text-glass data-invalid:shadow-[inset_0_0_0_2px_var(--bad)]",
  {
    variants: {
      variant: {
        primary: "bg-act text-act-ink hover:bg-act-hi shadow-[inset_0_1px_0_#ffffff35,inset_0_-2px_0_#1d0c2826,0_2px_4px_#15041517]",
        normal: "bg-key text-ink hover:bg-key-hi active:not-disabled:bg-key-lo data-popup-open:bg-key-hi shadow-[inset_0_1px_0_#ffffff0f]",
        quiet: "text-ink-2 hover:bg-key hover:text-ink data-popup-open:bg-key data-popup-open:text-ink off:shadow-none",
        danger: "bg-bad text-glass hover:brightness-110",
      },
      size: {
        md: "h-8 px-3 text-sm",
        lg: "h-10 px-4 text-body",
        icon: "size-8",
      },
    },
    defaultVariants: { variant: "normal", size: "md" },
  },
);

export type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof button> & {
    busy?: boolean;
    /** Has nothing to do right now. Unlike `disabled`, it keeps the focus when that happens after a press. */
    idle?: boolean;
  };

export function Button({ className, variant, size, busy, idle, disabled, children, onClick, "aria-invalid": invalid, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      data-surface=""
      aria-busy={busy || undefined}
      aria-disabled={busy || idle || undefined}
      data-idle={idle || undefined}
      // A button has no such state for a screen reader. The message it is described by says it.
      data-invalid={invalid || undefined}
      disabled={disabled}
      onClick={busy || idle ? undefined : onClick}
      className={cn(button({ variant, size }), className)}
      {...props}
    >
      <span className={cn("inline-flex min-w-0 items-center gap-[inherit]", busy && "opacity-0")}>{children}</span>
      {busy && <HourglassSimpleIcon weight="bold" className="absolute" />}
    </button>
  );
}
