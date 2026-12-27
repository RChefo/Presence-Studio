import { AlertDialog as Alert } from "@base-ui/react/alert-dialog";
import { Dialog as Plain } from "@base-ui/react/dialog";
import { XIcon } from "@phosphor-icons/react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { Button, button } from "./button";

interface Props {
  open: boolean;
  /** Asks to close. The dialog plays its exit when `open` becomes false. */
  onClose: () => void;
  /** After the exit, for a dialog that is only mounted while it is needed. */
  onClosed?: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** There are changes. A click beside the dialog is ignored, and leaving without saving asks. */
  dirty?: boolean;
  /** A question that has to be answered. It starts on the control marked with `data-first`. */
  alert?: boolean;
}

/** The first control to use: one marked with `data-first`, or else the first in the content. */
const first = (popup: HTMLElement | null) =>
  popup?.querySelector<HTMLElement>("[data-first]") ??
  [...(popup?.querySelectorAll<HTMLElement>("[data-content] :is(input, button, select, textarea, [tabindex])") ?? [])].find((el) => el.tabIndex >= 0 && !el.matches(":disabled")) ??
  true;

export function Dialog({ open, onClose, onClosed, title, description, children, footer, className, dirty, alert }: Props) {
  // Mounted closed and opened right after, so that the entrance also plays for a new dialog.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [asking, setAsking] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  // Anchor before Base UI moves focus inside. A missing trigger falls back to the centre.
  const attach = useCallback((el: HTMLDivElement | null) => {
    popup.current = el;
    const trigger = document.activeElement;
    if (!el || !(trigger instanceof HTMLElement) || trigger === document.body || el.contains(trigger)) return;
    const at = trigger.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = (at.left + at.width / 2 - box.left) * 100 / box.width;
    const y = (at.top + at.height / 2 - box.top) * 100 / box.height;
    el.style.setProperty("--origin", `${x}% ${y}%`);
  }, []);
  // Both have the same parts. An alert dialog cannot be dismissed by a click beside it.
  const Base = (alert ? Alert : Plain) as typeof Plain;

  return (
    <Base.Root
      open={open && mounted}
      onOpenChange={(next, details) => {
        if (next) return;
        if (!dirty) return onClose();
        details.cancel();
        if (details.reason !== "outside-press") setAsking(true);
      }}
      onOpenChangeComplete={(now) => !now && mounted && !open && onClosed?.()}
    >
      <Base.Portal>
        <Base.Backdrop className="fixed inset-0 z-40 bg-(--shade) transition-opacity duration-150 data-ending-style:duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Base.Viewport className="zoomed fixed inset-0 z-40 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden p-6 tight:p-2">
          <Base.Popup
            ref={attach}
            data-surface=""
            initialFocus={() => first(popup.current)}
            className={cn(
              "flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-lg bg-glass shadow-pop outline-none",
              "cut-dialog",
              className,
            )}
          >
            <header className="flex items-start gap-4 px-5 pt-4 pb-3 tight:px-4 low:pt-3 low:pb-2">
              <div className="me-auto min-w-0">
                <Base.Title dir="auto" className="wide text-[21px] leading-tight font-bold wrap-anywhere">
                  {title}
                </Base.Title>
                {description && <Base.Description className="mt-0.5 text-sm text-ink-2">{description}</Base.Description>}
              </div>
              {!alert && (
                <Base.Close aria-label={t.common.close} className={cn(button({ variant: "quiet", size: "icon" }), "-me-2")}>
                  <XIcon weight="bold" />
                </Base.Close>
              )}
            </header>
            <div data-content="" className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5 empty:hidden tight:px-4 low:pb-3">
              {children}
            </div>
            {footer && <footer className="flex flex-wrap justify-end gap-2 bg-panel px-5 py-3 tight:px-4 low:py-2">{footer}</footer>}
          </Base.Popup>
        </Base.Viewport>
        {dirty !== undefined && (
          <Dialog
            alert
            open={asking}
            onClose={() => setAsking(false)}
            title={t.common.discardTitle}
            description={t.common.discardText}
            className="max-w-sm"
            footer={
              <>
                <Button data-first="" onClick={() => setAsking(false)}>
                  {t.common.keepEditing}
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    setAsking(false);
                    onClose();
                  }}
                >
                  {t.common.discard}
                </Button>
              </>
            }
          />
        )}
      </Base.Portal>
    </Base.Root>
  );
}
