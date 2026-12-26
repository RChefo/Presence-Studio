import type { Profile } from "@bindings/Profile";
import { DotsSixVerticalIcon, DotsThreeIcon, DownloadSimpleIcon, MagnifyingGlassIcon, PlusIcon, StarIcon } from "@phosphor-icons/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState } from "react";
import { ProfilePicture } from "@/art";
import { edit } from "@/engine/draft";
import { call, editLibrary, get, go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon } from "@/lib/focus";
import { goLive } from "@/studio/actions";
import { liveStatus } from "@/studio/live";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { Input } from "@/ui/input";
import { Menu, WithContextMenu } from "@/ui/menu";
import { PageHeader } from "@/ui/page";
import { Select } from "@/ui/select";
import { shortcutText } from "@/ui/shortcut-input";
import { moved, useReorder } from "@/ui/reorder";
import { attempt } from "@/ui/toast";
import { profileEntries } from "./entries";
import { chooseImport, exportProfiles, importLibrary } from "./files";
import { newProfile } from "./new";

type Sort = "manual" | "name" | "recent" | "created";
const ALL = "*";
const FAVORITES = "*favorites";
const ROW = 50;

export function filterProfiles(all: Profile[], query: string, group: string, sort: Sort) {
  const q = query.trim().toLocaleLowerCase();
  const found = all.filter(
    (p) =>
      (group === ALL || (group === FAVORITES ? p.favorite : p.category === group)) &&
      (!q || [p.name, p.category, p.activity.name, p.activity.details, p.activity.state].some((s) => s.toLocaleLowerCase().includes(q))),
  );
  if (sort === "name") return found.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "recent") return found.sort((a, b) => b.usedMs - a.usedMs);
  if (sort === "created") return found.sort((a, b) => b.createdMs - a.createdMs);
  return found;
}

export function Profiles() {
  const profiles = useModel((m) => m.library.profiles);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(ALL);
  const [sort, setSort] = useState<Sort>("manual");
  const categories = useMemo(() => [...new Set(profiles.map((p) => p.category))].filter(Boolean).sort(), [profiles]);
  const shown = useMemo(() => filterProfiles(profiles, query, group, sort), [profiles, query, group, sort]);
  const free = sort === "manual" && !query && group === ALL;

  const order = (ids: string[]) => {
    const byId = new Map(profiles.map((p) => [p.id, p]));
    editLibrary({ profiles: ids.map((id) => byId.get(id)!) });
    void attempt(() => call("orderProfiles", { ids }));
  };

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] flow:grid-rows-[auto_auto_minmax(212px,1fr)] flow:overflow-y-auto">
      <PageHeader title={t.profiles.title} subtitle={profiles.length ? t.profiles.count(profiles.length) : undefined}>
        <Menu
          align="end"
          trigger={
            <IconButton label={t.common.more} variant="normal">
              <DotsThreeIcon weight="bold" />
            </IconButton>
          }
          entries={[
            {
              label: `${t.profiles.import}…`,
              icon: <DownloadSimpleIcon />,
              onClick: async () => {
                const library = await chooseImport();
                if (library) await importLibrary(library, false);
              },
            },
            { label: `${t.profiles.exportAll}…`, icon: <span className="size-4" />, disabled: !profiles.length, onClick: () => void exportProfiles(get().library.profiles) },
          ]}
        />
        <Button onClick={() => go("templates")}>{t.studio.fromTemplate}</Button>
        <Button variant="primary" onClick={() => void newProfile()}>
          <PlusIcon weight="bold" />
          {t.studio.newProfile}
        </Button>
      </PageHeader>
      {profiles.length ? (
        <>
          <div className="stage flex flex-wrap items-center gap-2 px-6 pb-3 tight:px-4">
            <div className="relative w-64">
              <MagnifyingGlassIcon className="pointer-events-none absolute start-2 top-1.5 size-4 text-ink-3" />
              <Input id="profile-search" type="search" className="ps-8" aria-label={t.common.search} placeholder={t.common.search} value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Select
              label={t.profiles.category}
              value={group}
              onChange={setGroup}
              options={[{ value: ALL, label: t.profiles.all }, { value: FAVORITES, label: t.profiles.favorites }, ...categories.map((c) => ({ value: c, label: c }))]}
            />
            <Select
              label={t.profiles.sort}
              value={sort}
              onChange={setSort}
              className="ms-auto tight:ms-0"
              options={(["manual", "name", "recent", "created"] as const).map((value) => ({ value, label: t.profiles.sorts[value] }))}
            />
          </div>
          {shown.length ? (
            <List profiles={shown} onOrder={free ? order : undefined} />
          ) : (
            <div className="stage px-6 py-4 tight:px-4">
              <p className="text-ink-2">{query ? t.common.nothingFound(query) : t.common.none}</p>
              <Button
                className="mt-3"
                onClick={() => {
                  setQuery("");
                  setGroup(ALL);
                  focusSoon("#profile-search");
                }}
              >
                {t.common.clearSearch}
              </Button>
            </div>
          )}
        </>
      ) : (
        <div className="stage grid content-start justify-items-start gap-2 px-6 py-8 tight:px-4">
          <h2 className="wide text-lg font-bold">{t.profiles.emptyTitle}</h2>
          <p className="max-w-[52ch] text-ink-2">{t.profiles.emptyText}</p>
        </div>
      )}
    </div>
  );
}

function List({ profiles, onOrder }: { profiles: Profile[]; onOrder?: (ids: string[]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({ count: profiles.length, getScrollElement: () => box.current, estimateSize: () => ROW, overscan: 8, getItemKey: (i) => profiles[i]!.id });
  const ids = profiles.map((p) => p.id);
  const reorder = useReorder({ ids, size: ROW, onOrder: onOrder ?? (() => {}) });
  return (
    <div ref={box} className="overflow-y-auto pb-6">
      <ul className="stage relative" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((row) => {
          const p = profiles[row.index]!;
          return (
            <li key={p.id} data-row={p.id} aria-setsize={profiles.length} aria-posinset={row.index + 1} className={cn("absolute inset-x-6 tight:inset-x-2", reorder.dragged === p.id && "z-10")} style={{ height: ROW, top: row.start, ...reorder.style(row.index) }}>
              <Row profile={p} odd={row.index % 2 === 0} grip={onOrder && reorder.grip(row.index)} onMove={onOrder && ((by) => onOrder(moved(ids, row.index, row.index + by)))} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Row({ profile: p, odd, grip, onMove }: { profile: Profile; odd: boolean; grip?: ReturnType<ReturnType<typeof useReorder>["grip"]>; onMove?: (by: number) => void }) {
  const status = useModel((m) => (m.state.profile === p.id ? liveStatus(m.state) : null));
  const draft = useModel((m) => p.id in m.library.drafts);
  const usedBy = useModel((m) => {
    const app = m.library.apps.find((a) => a.profile === p.id);
    if (app) return t.profiles.withApp(app.name || (m.knownApps.find((k) => k.id === app.id)?.name ?? app.id));
    const rule = m.library.rules.find((r) => r.enabled && ((r.action.type === "activate" && r.action.profile === p.id) || (r.action.type === "rotate" && r.action.profiles.includes(p.id))));
    return rule ? t.profiles.withRule(rule.name || t.automations.newRule) : t.profiles.byHand;
  });
  const failed = useModel((m) => m.state.failedShortcuts.includes(p.id));
  const entries = profileEntries(p);
  const text = `${t.kind[p.activity.kind]} · ${[p.activity.name, p.activity.details].filter(Boolean).join(", ") || t.card.ownName}`;
  const shortcut = shortcutText(p.shortcut);
  return (
    <WithContextMenu entries={entries}>
      <div className={cn("group grid h-full grid-cols-[24px_36px_minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_96px_auto] items-center gap-3 px-1.5 text-sm hover:bg-key tight:grid-cols-[24px_36px_minmax(0,1fr)_auto] tight:gap-2", odd && "bg-panel")}>
        {grip ? (
          <button
            type="button"
            aria-label={`${t.profiles.drag}: ${p.name}`}
            {...grip}
            onKeyDown={(e) => {
              const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
              if (!by || !e.altKey) return;
              e.preventDefault();
              onMove?.(by);
            }}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            className="grid size-6 touch-none place-items-center text-ink-3 hover:text-ink"
          >
            <DotsSixVerticalIcon weight="bold" />
          </button>
        ) : (
          <span className="grid place-items-center text-ink-2">{p.favorite && <StarIcon weight="fill" />}</span>
        )}
        <span className="size-9 overflow-hidden">
          <ProfilePicture icon={p.icon} color={p.color} />
        </span>
        <span className="flex min-w-0 items-center gap-2 tight:flex-wrap tight:gap-y-0">
          <button type="button" data-main="" dir="auto" onClick={() => edit(p.id)} className="h-7 min-w-0 truncate text-md font-semibold hover:underline tight:h-6">
            {p.name}
          </button>
          {grip && p.favorite && <StarIcon weight="fill" aria-label={t.profiles.favorites} className="size-3.5 shrink-0 text-ink-2" />}
          {status && (
            <span className={cn("shrink-0 rounded-sm px-1.5 py-px text-xs font-extrabold", status === "live" ? "bg-live text-live-ink" : "bg-key text-ink-2")}>{t.studio.tag[status]}</span>
          )}
          {draft && <span className="shrink-0 text-xs text-ink-3">{t.studio.tag.unsaved}</span>}
          {/* The columns after this one, where there is no room for them. */}
          <span dir="auto" className="hidden basis-full truncate text-xs text-ink-2 tight:block">
            {[text, usedBy, shortcut].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span dir="auto" className="truncate text-ink-2 tight:hidden">
          {text}
        </span>
        <span dir="auto" className="truncate text-ink-2 tight:hidden">
          {usedBy}
        </span>
        <kbd className={cn("truncate font-sans text-xs text-ink-3 tight:hidden", failed && "text-bad line-through")} title={failed ? t.profiles.shortcutTaken : undefined}>
          {shortcut}
        </kbd>
        <span className="flex gap-1">
          <Button variant="quiet" idle={!!status} aria-label={t.studio.goLiveOf(p.name)} onClick={() => void goLive(p.id)}>
            {t.studio.goLive}
          </Button>
          <Menu
            align="end"
            trigger={
              <IconButton label={`${t.common.more}: ${p.name}`}>
                <DotsThreeIcon weight="bold" />
              </IconButton>
            }
            entries={entries}
          />
        </span>
      </div>
    </WithContextMenu>
  );
}
