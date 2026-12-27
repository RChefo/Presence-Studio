import { Toast } from "@base-ui/react/toast";
import { XIcon } from "@phosphor-icons/react";
import { EngineError } from "@/engine/client";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { isFull, noteError } from "@/lib/errors";
import { button } from "./button";

export const toasts = Toast.createToastManager();

export interface Extra {
  description?: string;
  /** Something the user can do about it, right from the message. */
  action?: { label: string; run: () => void };
}

export function say(title: string, { description, action }: Extra = {}) {
  const id = toasts.add({
    title,
    description,
    timeout: action || description ? 8000 : 4000,
    actionProps: action && {
      children: action.label,
      onClick() {
        action.run();
        toasts.close(id);
      },
    },
  });
}
export const sayUndo = (title: string, run: () => void) => say(title, { action: { label: t.common.undo, run } });

const ERROR_MS = 12_000;
const shown = new Set<string>();

/**
 * Report a failure in plain words. The technical text goes to the console, and what is safe of it
 * into the problem report. The same failure twice is one message.
 */
export function fail(error: unknown, title: string = t.error, description?: string) {
  console.error(error);
  noteError(error);
  const id = `error:${title}`;
  shown.add(id);
  const text = description ?? (isFull(error) ? t.errors.full : error instanceof EngineError ? t.errors[error.code] : undefined);
  toasts.add({ id, title, description: text, type: "error", timeout: ERROR_MS, priority: "high", onRemove: () => void shown.delete(id) });
}

/** A failure belongs to the page it happened on. */
export function clearErrors() {
  for (const id of shown) toasts.close(id);
}

/** Run something and report a failure. Resolves to whether it worked. */
export async function attempt(work: () => Promise<unknown>, title?: string) {
  try {
    await work();
    return true;
  } catch (error) {
    fail(error, title);
    return false;
  }
}

function List() {
  const { toasts: list } = Toast.useToastManager();
  return list.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      data-surface=""
      swipeDirection={["down", "right"]}
      className={cn(
        "flex items-center gap-3 rounded-lg bg-ink py-2.5 ps-4 pe-2.5 text-glass shadow-pop",
        "transition-[opacity,transform] duration-200 ease-out data-ending-style:duration-100 data-ending-style:opacity-0 data-starting-style:transform-[translateY(12px)] data-starting-style:opacity-0",
      )}
    >
      <Toast.Content className="me-auto min-w-0">
        <Toast.Title className="text-md font-semibold wrap-anywhere" />
        <Toast.Description className="mt-0.5 text-sm" />
      </Toast.Content>
      <Toast.Action className="h-8 shrink-0 rounded-md bg-glass/10 px-3 text-sm font-bold underline underline-offset-2 hover:no-underline focus-visible:outline-glass" />
      <Toast.Close aria-label={t.common.close} className={cn(button({ variant: "quiet", size: "icon" }), "text-glass hover:bg-glass/15 hover:text-glass focus-visible:outline-glass")}>
        <XIcon weight="bold" />
      </Toast.Close>
    </Toast.Root>
  ));
}

export function Toaster() {
  return (
    <Toast.Provider toastManager={toasts} limit={3}>
      <Toast.Portal>
        <Toast.Viewport className="zoomed fixed bottom-4 left-1/2 z-60 grid w-max max-w-[min(32rem,calc(100%-2rem))] min-w-[min(18rem,calc(100%-2rem))] -translate-x-1/2 gap-2 tight:bottom-2">
          <List />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
