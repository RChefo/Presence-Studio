import { Popover } from "@base-ui/react/popover";
import { BracketsCurlyIcon } from "@phosphor-icons/react";
import type { Source } from "@bindings/Source";
import type { Var } from "@bindings/Var";
import { useMemo, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { menuItem } from "@/ui/menu";
import { useVariables, variableHint } from "@/ui/variable-input";

const SOURCES: Source[] = ["builtin", "detection", "editor", "browser", "media"];

/** Those that match, best first: the name itself, then names and words that start with it, then the rest. */
export function findVariables<V extends { name: Var }>(all: V[], query: string): V[] {
  const q = query.trim().toLowerCase().replace(/^\{|\}$/g, "");
  if (!q) return all;
  const rank = ({ name }: V) => {
    const words = t.vars.names[name].toLowerCase();
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    if (words.split(" ").some((w) => w.startsWith(q))) return 2;
    return name.includes(q) || words.includes(q) ? 3 : null;
  };
  return all
    .map((v) => ({ v, rank: rank(v) }))
    .filter((x) => x.rank !== null)
    .sort((a, b) => a.rank! - b.rank!)
    .map((x) => x.v);
}

/** Every variable with what it shows right now. */
export function VariablePicker({ onPick, disabled }: { onPick: (name: string) => void; disabled?: boolean }) {
  const variables = useVariables();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const found = useMemo(() => findVariables(variables, query), [variables, query]);
  const searching = !!query.trim();
  /** By where they come from. A search puts the best match first instead. */
  const groups = searching ? [[t.cutout.insert, found] as const] : SOURCES.map((s) => [t.vars.sources[s], found.filter((v) => v.source === s)] as const);
  const pick = (name: string) => {
    setOpen(false);
    setQuery("");
    onPick(name);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger disabled={disabled} render={<Button variant="quiet" className="cut-insert" title={t.cutout.insert} aria-label={t.cutout.insert} />}>
        <BracketsCurlyIcon />
        <span>{t.cutout.insert}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={6} collisionPadding={8} className="z-50">
          <Popover.Popup className="pop zoomed flex max-h-[min(26rem,var(--room-y))] w-88 max-w-(--room-x) flex-col rounded-lg bg-glass shadow-pop outline-none">
            <div className="p-2">
              <Popover.Title className="sr-only">{t.cutout.insert}</Popover.Title>
              <Input
                autoFocus
                placeholder={t.workshop.findValue}
                aria-label={t.workshop.findValue}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && found[0]) pick(found[0].name);
                }}
              />
            </div>
            <div className="min-h-0 overflow-y-auto px-1 pb-1">
              {groups.map(([title, list]) => {
                if (!list.length) return null;
                return (
                  <section key={title} aria-label={title}>
                    {!searching && <h3 className="px-[9px] pt-2 pb-1 text-xs font-medium text-ink-3">{title}</h3>}
                    {list.map((v) => (
                      <button
                        key={v.name}
                        type="button"
                        // Enter in the search field takes this one.
                        data-highlighted={(searching && v === found[0]) || undefined}
                        onClick={() => pick(v.name)}
                        className={cn(menuItem, "h-auto min-h-[30px] w-full py-1 text-start hover:bg-key focus-visible:bg-key focus-visible:-outline-offset-2")}
                      >
                        <span className="min-w-0 flex-1">
                          <bdi className="block font-semibold">{t.vars.names[v.name]}</bdi>
                          <bdi className="block truncate text-xs text-ink-3">{variableHint(v)}</bdi>
                        </span>
                        <span dir="ltr" className="shrink-0 text-xs font-normal text-ink-3">{`{${v.name}}`}</span>
                      </button>
                    ))}
                  </section>
                );
              })}
              {!found.length && <p className="px-[9px] py-3 text-sm text-ink-2">{t.common.nothingFound(query)}</p>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
