import type { Profile } from "@bindings/Profile";
import { PlusIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ProfilePicture } from "@/art";
import { edit } from "@/engine/draft";
import { go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { profileEntries } from "@/profiles/entries";
import { newProfile } from "@/profiles/new";
import { Button } from "@/ui/button";
import { Menu, WithContextMenu } from "@/ui/menu";
import { Tooltip } from "@/ui/tooltip";
import { liveStatus } from "./live";

const WIDTH = 146;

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
  const box = useRef<HTMLElement>(null);
  const [count, setCount] = useState(6);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setCount(Math.max(2, Math.min(9, Math.floor((el.clientWidth - 32 - 52) / (WIDTH + 8)))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const shown = useMemo(() => quickProfiles(profiles, count, [editing, shows]), [profiles, count, editing, shows]);
  const tag = t.studio.tag;

  return (
    <section ref={box} aria-label={t.studio.profiles} className="stage flex gap-2 px-4 pb-4 short:pb-3">
      <ul className="grid min-w-0 flex-1 gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(shown.length, Math.min(count, 6))}, minmax(0, 1fr))` }}>
        {shown.map(({ profile: p, at }) => {
          const its = p.id === shows ? status : null;
          const live = its === "live";
          const unsaved = p.id === editing ? dirty : p.id in drafts;
          const notes = [its ? tag[its] : p.id === editing && !unsaved && tag.open, unsaved && tag.unsaved].filter(Boolean).join(" · ");
          const key = at < 9 ? at + 1 : null;
          return (
            <li key={p.id} data-row={p.id} className="min-w-0">
              <WithContextMenu entries={profileEntries(p)}>
                <Tooltip text={key && t.studio.openWith(key)}>
                  <button
                    type="button"
                    data-surface=""
                    data-main=""
                    aria-pressed={p.id === editing}
                    aria-keyshortcuts={key ? `Control+${key}` : undefined}
                    onClick={() => edit(p.id)}
                    className={cn(
                      "grid h-13 w-full grid-cols-[40px_minmax(0,1fr)] items-center gap-2.5 rounded-md bg-key p-1.5 pe-2.5 text-start font-semibold short:h-11 short:grid-cols-[32px_minmax(0,1fr)] low:h-9 low:grid-cols-[24px_minmax(0,1fr)] low:gap-2",
                      "shadow-[0_3px_0_var(--key-lo)] transition-[translate,background-color] hover:bg-key-hi active:translate-y-0.5",
                      "aria-pressed:shadow-[0_3px_0_var(--key-lo),0_0_0_2px_var(--ink)]",
                      live && "bg-live text-live-ink hover:bg-live",
                    )}
                  >
                    <span className="size-10 overflow-hidden short:size-8 low:size-6">
                      <ProfilePicture icon={p.icon} color={p.color} />
                    </span>
                    <span className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)_auto] self-stretch gap-x-2 low:leading-[1.15]", notes && "content-center")}>
                      <span className="flex min-w-0 items-center">
                        <span dir="auto" className={cn("min-w-0", notes ? "truncate" : "line-clamp-2 leading-[1.2] wrap-anywhere")}>
                          {p.name}
                        </span>
                      </span>
                      <kbd aria-hidden className={cn("nums self-start font-sans text-xs", !live && "text-ink-2")}>
                        {key}
                      </kbd>
                      {notes && <small className={cn("col-span-2 truncate text-xs font-medium low:text-[10.5px] low:leading-[1.15]", live ? "font-bold" : "text-ink-2")}>{notes}</small>}
                    </span>
                  </button>
                </Tooltip>
              </WithContextMenu>
            </li>
          );
        })}
      </ul>
      <Menu
        align="end"
        trigger={
          <Tooltip text={t.studio.newProfile}>
            <Button aria-label={t.studio.newProfile} className="h-13 w-11 text-ink-2 shadow-[0_3px_0_var(--key-lo)] short:h-11 low:h-9">
              <PlusIcon />
            </Button>
          </Tooltip>
        }
        entries={[
          { label: t.studio.emptyProfile, onClick: () => void newProfile() },
          { label: t.studio.fromTemplate, onClick: () => go("templates") },
          "line",
          { label: t.studio.allProfiles, onClick: () => go("profiles") },
        ]}
      />
    </section>
  );
}
