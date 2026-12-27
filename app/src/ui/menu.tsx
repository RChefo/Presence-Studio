import { CaretRightIcon, CheckIcon } from "@phosphor-icons/react";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Menu as Base } from "@base-ui/react/menu";
import type { ReactElement, ReactNode } from "react";
import { cn } from "@/lib/cn";

export const menuPopup =
  "pop zoomed min-w-44 overflow-y-auto rounded-lg bg-glass p-1.5 text-ink shadow-pop outline-none";
export const menuItem =
  "flex min-h-8 items-center gap-2.5 rounded-md px-2.5 py-1 text-sm font-medium outline-none select-none " +
  "data-highlighted:bg-key data-highlighted:text-ink data-disabled:text-ink-3 [&_svg]:size-4 [&_svg]:shrink-0";

export type Entry =
  | { label: string; icon?: ReactNode; keys?: string; onClick: () => void; disabled?: boolean; danger?: boolean; current?: boolean }
  | { label: string; checked: boolean; onChange: (on: boolean) => void }
  | { label: string; icon?: ReactNode; items: Entry[] }
  | { heading: string }
  | "line";

function Entries({ entries }: { entries: Entry[] }) {
  return entries.map((e, i) => {
    if (e === "line") return <Base.Separator key={i} className="my-1 h-px bg-rule" />;
    if ("heading" in e)
      return (
        <div key={i} className="px-[9px] pt-1.5 pb-1 text-xs font-medium text-ink-3">
          {e.heading}
        </div>
      );
    if ("items" in e)
      return (
        <Base.SubmenuRoot key={i}>
          <Base.SubmenuTrigger className={cn(menuItem, "data-popup-open:bg-key")}>
            {e.icon}
            {e.label}
            <span aria-hidden className="ms-auto text-ink-3 rtl:-scale-x-100">
              <CaretRightIcon weight="bold" />
            </span>
          </Base.SubmenuTrigger>
          <Popup entries={e.items} offset={2} />
        </Base.SubmenuRoot>
      );
    if ("checked" in e)
      return (
        <Base.CheckboxItem key={i} checked={e.checked} onCheckedChange={e.onChange} closeOnClick className={menuItem}>
          {e.label}
          <Base.CheckboxItemIndicator className="ms-auto"><CheckIcon weight="bold" /></Base.CheckboxItemIndicator>
        </Base.CheckboxItem>
      );
    return (
      <Base.Item key={i} disabled={e.disabled} aria-current={e.current ? "page" : undefined} onClick={e.onClick} className={cn(menuItem, e.danger && "text-bad", e.current && "bg-key font-bold")}>
        {e.icon}
        {e.label}
        {e.keys && <kbd className="ms-auto ps-4 font-sans text-xs text-ink-3">{e.keys}</kbd>}
      </Base.Item>
    );
  });
}

function Popup({ entries, offset = 4, align = "start" }: { entries: Entry[]; offset?: number; align?: "start" | "center" | "end" }) {
  return (
    <Base.Portal>
      <Base.Positioner sideOffset={offset} align={align} collisionPadding={8} className="z-50">
        <Base.Popup className={cn(menuPopup, "max-h-(--room-y) max-w-(--room-x)")}>
          <Entries entries={entries} />
        </Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  );
}

export function Menu({ trigger, entries, align }: { trigger: ReactElement; entries: Entry[]; align?: "start" | "center" | "end" }) {
  return (
    <Base.Root>
      <Base.Trigger render={trigger} />
      <Popup entries={entries} align={align} />
    </Base.Root>
  );
}

/** The same entries on a right click. Everything in it also has to be reachable another way. */
export function WithContextMenu({ entries, children }: { entries: Entry[]; children: ReactElement }) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={children} />
      <Popup entries={entries} offset={0} />
    </ContextMenu.Root>
  );
}
