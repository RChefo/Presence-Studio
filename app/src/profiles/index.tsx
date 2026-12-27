import type { Profile } from "@bindings/Profile";
import { BroadcastIcon, DotsSixVerticalIcon, DotsThreeIcon, DownloadSimpleIcon, ExportIcon, MagnifyingGlassIcon, PlusIcon, StarIcon } from "@phosphor-icons/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useMemo, useRef, useState } from "react";
import { COLORS, GLYPHS, ProfilePicture } from "@/art";
import { edit } from "@/engine/draft";
import { call, editLibrary, get, go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon } from "@/lib/focus";
import { changeProfile, goLive } from "@/studio/actions";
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
import { useOwnName } from "@/discord/app";
import { profileEntries, publishLabel } from "./entries";
import { chooseImport, exportProfiles, importLibrary } from "./files";
import { newProfile } from "./new";

type Sort = "manual" | "name" | "recent" | "created";
const ALL = "*";
const FAVORITES = "*favorites";
const ROW = 62;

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
    <div className="work-page grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] flow:grid-rows-[auto_auto_minmax(212px,1fr)] flow:overflow-y-auto">
      <PageHeader title={t.profiles.title} subtitle={!profiles.length ? undefined : shown.length < profiles.length ? t.profiles.found(shown.length, t.profiles.count(profiles.length)) : t.profiles.count(profiles.length)}>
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
            { label: `${t.profiles.exportAll}…`, icon: <ExportIcon />, disabled: !profiles.length, onClick: () => void exportProfiles(get().library.profiles) },
          ]}
        />
        {profiles.length > 0 && <Button onClick={() => go("templates")}>{t.studio.fromTemplate}</Button>}
        <Button variant={profiles.length ? "primary" : "normal"} onClick={() => void newProfile()}>
          <PlusIcon weight="bold" />
          {t.studio.newProfile}
        </Button>
      </PageHeader>
      {profiles.length ? (
        <>
          <div className="work-toolbar">
            <div className="relative w-full max-w-72">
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
            <div role="status" className="work-blank overflow-y-auto">
              <p className="text-ink-2">{query ? t.common.nothingFound(query) : t.workshop.emptyGroup}</p>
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
        <div className="work-blank overflow-y-auto row-span-2">
          <span className="work-spines" aria-hidden>{["coding", "gaming", "designing"].map((icon) =>
            <ProfilePicture key={icon} icon={icon} color="teal" />)}</span>
          <h2 className="wide text-lg font-bold">{t.profiles.emptyTitle}</h2>
          <p className="max-w-[52ch] text-ink-2">{t.profiles.emptyText}</p>
          <Button variant="primary" onClick={() => go("templates")}>{t.studio.fromTemplate}</Button>
        </div>
      )}
    </div>
  );
}

function List({ profiles, onOrder }: { profiles: Profile[]; onOrder?: (ids: string[]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const ids = useMemo(() => profiles.map((p) => p.id), [profiles]);
  const getItemKey = useCallback((index: number) => ids[index]!, [ids]);
  const rows = useVirtualizer({ count: ids.length, getScrollElement: () => box.current, estimateSize: () => ROW, overscan: 8, getItemKey });
  const reorder = useReorder({ ids, size: ROW, onOrder: onOrder ?? (() => {}) });
  return (
    <div ref={box} className="overflow-y-auto pb-6">
      <ul className="work-shelf relative" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((row) => {
          const p = profiles[row.index]!;
          return (
            <li key={p.id} data-row={p.id} aria-setsize={profiles.length} aria-posinset={row.index + 1} className={cn("absolute inset-x-0", reorder.dragged === p.id && "z-10")} style={{ height: ROW, top: row.start, ...reorder.style(row.index) }}>
              <Row profile={p} grip={onOrder && reorder.grip(row.index)} onMove={onOrder && ((by) => onOrder(moved(ids, row.index, row.index + by)))} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Row({ profile: p, grip, onMove }: { profile: Profile; grip?: ReturnType<ReturnType<typeof useReorder>["grip"]>; onMove?: (by: number) => void }) {
  const status = useModel((m) => (m.state.profile === p.id ? liveStatus(m.state) : null));
  const draft = useModel((m) => p.id in m.library.drafts);
  const usedBy = useModel((m) => {
    const app = m.library.apps.find((a) => a.profile === p.id);
    if (app) return t.profiles.withApp(app.name || (m.knownApps.find((k) => k.id === app.id)?.name ?? app.id));
    const rule = m.library.rules.find((r) => r.enabled && ((r.action.type === "activate" && r.action.profile === p.id) || (r.action.type === "rotate" && r.action.profiles.includes(p.id))));
    return rule ? t.profiles.withRule(rule.name || t.automations.newRule) : t.profiles.byHand;
  });
  const failed = useModel((m) => m.state.failedShortcuts.includes(p.id));
  const entries = profileEntries(p, draft);
  const action = publishLabel(draft, status === "live");
  const ownName = useOwnName(p.activity.appId);
  const note = status === "live" ? t.workshop.unshared : t.studio.tag.unsaved;
  const text = `${t.kind[p.activity.kind]} · ${[p.activity.name, p.activity.details].filter(Boolean).join(", ") || ownName}`;
  const shortcut = shortcutText(p.shortcut);
  const colors = p.icon in GLYPHS ? COLORS[p.color] : undefined;
  return (
    <WithContextMenu entries={entries}>
      <div className="shelf-row">
        <div className="shelf-band" data-art={p.icon} style={colors ? { backgroundColor: colors[0], color: colors[1] } : undefined}>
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
            className="grid h-full w-full touch-none cursor-grab place-items-center"
          >
            <DotsSixVerticalIcon weight="bold" />
          </button>
        ) : (
          <span />
        )}
        <button type="button" data-main="" title={p.name} onClick={() => edit(p.id)} className="shelf-profile">
          <span className="shelf-art"><ProfilePicture icon={p.icon} color={p.color} /></span>
          <span className="min-w-0 text-start">
            <bdi className="block truncate font-bold">{p.name}</bdi>
            <span className="flex min-w-0 items-center gap-1 text-xs">
              {status && <span className={cn("truncate rounded-sm px-1 font-bold", status === "live" && "bg-live text-live-ink")}>{t.studio.tag[status]}</span>}
              {draft && <span className="truncate" title={note}>{status && "· "}{note}</span>}
              {!status && !draft && <bdi className="truncate">{p.category}</bdi>}
            </span>
          </span>
        </button>
        <button className="shelf-star" type="button" aria-pressed={p.favorite}
          aria-label={p.favorite ? t.profiles.unfavoriteOf(p.name) : t.profiles.favoriteOf(p.name)}
          onClick={() => void changeProfile(p, { favorite: !p.favorite })}>
          <StarIcon weight={p.favorite ? "fill" : "regular"} size={16} />
        </button>
        </div>
        <button type="button" tabIndex={-1} onClick={() => edit(p.id)} className="shelf-description" title={[text, usedBy, shortcut].filter(Boolean).join(" · ")}>
          <bdi className="block truncate font-medium">{text}</bdi>
          <bdi className="block truncate text-sm text-ink-3">{usedBy}</bdi>
        </button>
        <kbd className={cn("shelf-key truncate font-sans text-xs text-ink-2", failed && "text-bad line-through")} title={failed ? t.profiles.shortcutTaken : shortcut}>
          {shortcut}
        </kbd>
        <Button variant="quiet" className="shelf-action" idle={!!status && !draft}
          aria-label={action + " · " + p.name} title={action}
          onClick={() => void goLive(p.id)}>
          <BroadcastIcon /><span>{action}</span>
        </Button>
        <Menu align="end" trigger={<IconButton label={t.common.more + " · " + p.name}><DotsThreeIcon weight="bold" /></IconButton>} entries={entries} />
      </div>
    </WithContextMenu>
  );
}
