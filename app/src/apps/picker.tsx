import { Popover } from "@base-ui/react/popover";
import type { SeenApp } from "@bindings/SeenApp";
import { AppWindowIcon, FolderOpenIcon } from "@phosphor-icons/react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { call, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { pickProgram, platform, programIcon, programName } from "@/lib/native";
import { Input } from "@/ui/input";
import { menuItem } from "@/ui/menu";

export interface AppChoice {
  /** Known identifier, or `custom:<key>`. */
  id: string;
  name: string;
  keys: string[];
}

export function useAppName(id: string) {
  return useModel((m) => m.library.apps.find((a) => a.id === id)?.name || m.knownApps.find((k) => k.id === id)?.name || id.replace(/^custom:/, ""));
}

export function AppIcon({ path, className }: { path?: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    if (path) void programIcon(path).then((s) => on && setSrc(s));
    return () => void (on = false);
  }, [path]);
  return src ? <img src={src} alt="" className={cn("size-5 shrink-0", className)} /> : <AppWindowIcon aria-hidden className={cn("size-5 shrink-0 text-ink-2", className)} />;
}

const title = (key: string) => {
  const base = key.replace(/\.exe$/i, "").split(/[./]/).pop() || key;
  return base.charAt(0).toUpperCase() + base.slice(1);
};
const seenChoice = (s: SeenApp): AppChoice =>
  s.id ? { id: s.id, name: s.name ?? s.id, keys: [] } : { id: `custom:${s.key}`, name: s.name ?? title(s.key), keys: [s.key] };

/** Choose an app: what was used lately, what we know, or any program on the computer. */
export function AppPicker({ trigger, onPick, exclude = [] }: { trigger: ReactElement; onPick: (app: AppChoice, path?: string) => void; exclude?: string[] }) {
  const known = useModel((m) => m.knownApps);
  const mine = useModel((m) => m.library.apps);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [seen, setSeen] = useState<SeenApp[]>([]);
  useEffect(() => {
    if (open)
      void call("recentApps")
        .then((list) => Promise.all(list.map(async (s) => (s.id || !s.path ? s : { ...s, name: (await programName(s.path)) ?? s.name }))))
        .then(setSeen, () => {});
    else setQuery("");
  }, [open]);

  const groups = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const used = new Set(exclude);
    const take = (list: (AppChoice & { path?: string })[]) =>
      list.filter((a) => {
        if (used.has(a.id) || (q && !a.name.toLocaleLowerCase().includes(q))) return false;
        used.add(a.id);
        return true;
      });
    return [
      { label: t.apps.seen, list: take(seen.map((s) => ({ ...seenChoice(s), path: s.path }))) },
      {
        label: t.apps.known,
        list: take([
          ...mine.filter((a) => a.id.startsWith("custom:")).map(({ id, name, keys }) => ({ id, name, keys })),
          ...known.map((k) => ({ id: k.id, name: k.name, keys: [] })),
        ]),
      },
    ].filter((g) => g.list.length);
  }, [seen, known, mine, query, exclude]);

  const pick = (a: AppChoice & { path?: string }) => {
    setOpen(false);
    onPick({ id: a.id, name: a.name, keys: a.keys }, a.path);
  };
  const browse = async () => {
    const path = await pickProgram(t.apps.pickProgram);
    if (!path) return;
    const file = path.split(/[\\/]/).pop() ?? path;
    const key = file.toLowerCase();
    pick({ id: `custom:${key}`, name: (await programName(path)) ?? title(file), keys: [key], path });
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={trigger} />
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50">
          <Popover.Popup className="pop zoomed flex max-h-[min(24rem,var(--room-y))] w-72 max-w-(--room-x) flex-col rounded-lg bg-glass shadow-pop outline-none">
            <Popover.Title className="sr-only">{t.automations.pickApp}</Popover.Title>
            <div className="p-2">
              <Input
                autoFocus
                aria-label={t.common.search}
                placeholder={t.common.search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  const first = groups[0]?.list[0];
                  if (e.key === "Enter" && first) pick(first);
                }}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-1">
              {groups.map((g) => (
                <section key={g.label} aria-label={g.label}>
                  <h3 className="px-[9px] pt-1.5 pb-1 text-xs font-medium text-ink-3">{g.label}</h3>
                  {g.list.map((a) => (
                    <button key={a.id} type="button" onClick={() => pick(a)} className={cn(menuItem, "w-full text-start hover:bg-key focus-visible:bg-key focus-visible:-outline-offset-2")}>
                      <AppIcon path={a.path} className="size-4" />
                      <span className="truncate">{a.name}</span>
                    </button>
                  ))}
                </section>
              ))}
              {!groups.length && <p className="px-[9px] py-2 text-sm text-ink-2">{t.common.nothingFound(query)}</p>}
            </div>
            {platform === "windows" && (
              <button type="button" onClick={browse} className={cn(menuItem, "m-1 shrink-0 text-start hover:bg-key focus-visible:-outline-offset-2")}>
                <FolderOpenIcon />
                {t.apps.pickProgram}…
              </button>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
