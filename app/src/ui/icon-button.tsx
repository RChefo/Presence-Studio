import type { ReactNode } from "react";
import { Button, type ButtonProps } from "./button";
import { Tooltip } from "./tooltip";

export function IconButton({ label, hint, children, variant = "quiet", ...props }: Omit<ButtonProps, "size"> & { label: string; hint?: string; children?: ReactNode }) {
  return (
    <Tooltip text={hint ? `${label} (${hint})` : label}>
      <Button size="icon" variant={variant} aria-label={label} {...props}>
        {children}
      </Button>
    </Tooltip>
  );
}
