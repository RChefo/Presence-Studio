import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button, type ButtonProps } from "./button";
import { Tooltip } from "./tooltip";

export function IconButton({ label, hint, children, variant = "quiet", className, ...props }: Omit<ButtonProps, "size"> & { label: string; hint?: string; children?: ReactNode }) {
  return (
    <Tooltip text={hint ? `${label} (${hint})` : label}>
      <Button size="icon" className={cn("rounded-full [&_svg]:size-[17px]", className)} variant={variant} aria-label={label} {...props}>
        {children}
      </Button>
    </Tooltip>
  );
}
