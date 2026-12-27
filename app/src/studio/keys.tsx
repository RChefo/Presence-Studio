import { Popover } from "@base-ui/react/popover";
import { CaretDownIcon, DotsThreeIcon, PlusIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import type { Profile } from "@bindings/Profile";
import { ProfilePicture } from "@/art";
import { edit } from "@/engine/draft";
import { go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { profileEntries } from "@/profiles/entries";
import { newProfile } from "@/profiles/new";
import { Button } from "@/ui/button";
import { Menu, WithContextMenu } from "@/ui/menu";
import { liveStatus } from "./live";

/** Favourites first, then the user's order. Ctrl 1 to 9 open the first nine, whatever is shown. */
export const quickOrder = (all: Profile[]) => [...all.filter((p) => p.favorite), ...all.filter((p) => !p.favorite)];

/**
 * The keys there is room for. A profile that is live or open is always among them: it takes a place
 * at the end, and the others keep theirs. `at` is the place in the whole order.
 */
export function quickProfiles(all: Profile[], count: number, keep: (string | null)[]) {
  const sorted = quickOrder(all).map((profile, at) => ({ profile, at }));
  const extra = sorted.slice(count).filter((x) => keep.includes(x.profile.id));
  // Those that have to stay are never pushed out by one another.
  const shown = sorted.slice(0, count);
  for (let i = shown.length - 1; i >= 0 && shown.length + extra.length > count; i--) if (!keep.includes(shown[i]!.profile.id)) shown.splice(i, 1);
  return [...shown, ...extra];
}

export function ProfileKeys({ editing, dirty }: { editing: string; dirty: boolean }) {
  const profiles = useModel((m) => m.library.profiles);
  const drafts = useModel((m) => m.library.drafts);
  const shows = useModel((m) => (m.state.rendered ? m.state.profile : null));
  const status = useModel((m) => liveStatus(m.state));
  const [open, setOpen] = useState(false);
  const shown = useMemo(() => quickProfiles(profiles, 9, [editing, shows]), [profiles, editing, shows]);
  const tag = t.studio.tag;
  const current = profiles.find((p) => p.id === editing);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="cut-switcher" title={t.studio.profiles} aria-label={t.studio.profiles + " · " + current?.name}>
        <SquaresFourIcon weight="bold" size={19} />
        <bdi className="truncate">{current?.name}</bdi>
        <CaretDownIcon size={15} weight="bold" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={6} collisionPadding={8} className="z-50">
          <Popover.Popup className="pop zoomed flex max-h-(--room-y) w-100 max-w-(--room-x) flex-col overflow-hidden rounded-lg bg-glass shadow-pop outline-none">
            <Popover.Title className="px-4 py-3 text-body font-bold">{t.studio.profiles}</Popover.Title>
            <ul className="min-h-0 overflow-y-auto">
              {shown.map(({ profile: p, at }) => {
                const its = p.id === shows ? status : null;
                const unsaved = p.id === editing ? dirty : p.id in drafts;
                const notes = [its ? tag[its] : p.id === editing && !unsaved && tag.open, unsaved && (its === "live" ? t.workshop.unshared : tag.unsaved)].filter(Boolean).join(" · ");
                const key = at < 9 ? at + 1 : null;
                return (
                  <li key={p.id} data-row={p.id} data-art={p.icon} className="cut-strip">
                    <WithContextMenu entries={profileEntries(p, unsaved)}>
                      <button
                        type="button" data-main="" title={key ? t.studio.openWith(key) : p.name} aria-pressed={p.id === editing}
                        aria-keyshortcuts={key ? `Control+${key}` : undefined}
                        onClick={() => { setOpen(false); edit(p.id); }}
                      >
                        <kbd aria-hidden className="nums font-sans text-xs text-ink-3">{key}</kbd>
                        <span className="cut-slice"><ProfilePicture icon={p.icon} color={p.color} /></span>
                        <bdi className="truncate text-start font-bold">{p.name}</bdi>
                        <span className={cn("truncate rounded-sm px-1 text-xs", its === "live" ? "bg-live text-live-ink" : "text-ink-2")}>{notes}</span>
                      </button>
                    </WithContextMenu>
                    <Menu align="end" entries={profileEntries(p, unsaved)} trigger={
                      <Button variant="quiet" size="icon" aria-label={t.common.more + " · " + p.name}><DotsThreeIcon weight="bold" /></Button>
                    } />
                  </li>
                );
              })}
            </ul>
            <Popover.Close render={<Button variant="quiet" className="m-2" />} onClick={() => go("profiles")}>
              {t.studio.allProfiles}
            </Popover.Close>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function NewProfile() {
  return (
    <Menu
      trigger={
        <Button variant="quiet" aria-label={t.studio.newProfile} title={t.studio.newProfile} className="cut-new">
          <PlusIcon weight="bold" /><span>{t.studio.newProfile}</span>
        </Button>
      }
      entries={[
        { label: t.studio.fromTemplate, onClick: () => go("templates") },
        { label: t.studio.emptyProfile, onClick: () => void newProfile() },
        "line",
        { label: t.studio.allProfiles, onClick: () => go("profiles") },
      ]}
    />
  );
}
