import { CursorIcon, MoonIcon, SunIcon } from "@phosphor-icons/react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Scene } from "@/art/scenes";
import { Discord, type DiscordTheme, type Part, type Viewer } from "@/discord";
import type { Draft } from "@/engine/draft";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { move, unfoldArt } from "@/lib/motion";
import { zoom } from "@/lib/size";
import { Button } from "@/ui/button";
import { Menu } from "@/ui/menu";
import { Segmented } from "@/ui/segmented";
import { droppedPicture, type PictureDrop } from "./computer";
import { controlId, fieldName } from "./issues";
import type { CardFrame, DraftPreview } from "./preview";

type View = Viewer | "list";
const themes: DiscordTheme[] = ["dark", "light", "ash", "onyx"];
const THEME = "preview-theme";

function initialTheme(): DiscordTheme {
  const saved = localStorage.getItem(THEME);
  return themes.find((key) => key === saved) ?? (document.documentElement.dataset.theme === "light" ? "light" : "dark");
}

interface Hit {
  part: Part;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Observe Discord's layout, including reflow inside a fixed-width popout.
 * The sibling hit layer never participates in the measurement. */
function useHits() {
  const content = useRef<HTMLDivElement>(null);
  const [hits, setHits] = useState<Hit[]>([]);
  useLayoutEffect(() => {
    const box = content.current!;
    let parts: HTMLElement[] = [];
    const measure = () => {
      const origin = box.getBoundingClientRect();
      const z = zoom();
      setHits(parts.map((part) => {
        const r = part.getBoundingClientRect();
        return {
          part: part.dataset.part as Part,
          x: (r.left - origin.left) / z, y: (r.top - origin.top) / z,
          width: r.width / z, height: r.height / z,
        };
      }));
    };
    const sizes = new ResizeObserver(measure);
    const observe = () => {
      sizes.disconnect();
      parts = Array.from(box.querySelectorAll<HTMLElement>("[data-part]"));
      sizes.observe(box);
      for (const el of parts) sizes.observe(el);
    };
    // Lines, buttons and whole surfaces can be exchanged without a size change.
    const tree = new MutationObserver((records) => {
      if (records.some((r) => r.type === "attributes" || [...r.addedNodes, ...r.removedNodes].some((node) => node.nodeType === 1))) observe();
    });
    tree.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-part", "data-theme-of"] });
    observe();
    return () => { tree.disconnect(); sizes.disconnect(); };
  }, []);
  return { content, hits };
}

function destination(part: Part, draft: Draft, preview: DraftPreview) {
  if (part === "large" || part === "small") return part + ".src";
  if (!part.startsWith("buttons.")) return part;
  // The engine drops blank rows before rendering.
  const index = Number(part.split(".")[1]);
  const rows = draft.activity.buttons.map((b, i) => ({ ...b, i })).filter((b) => b.label.trim() || b.url.trim());
  const shown = preview.rendered.buttons[index];
  const row = rows[index]?.label === shown?.label ? rows[index] : rows.find((b) => b.label === shown?.label);
  return `buttons.${row?.i ?? index}.label`;
}

/** A moving edge uncovers the new sheet, with the old one beneath until the cut finishes.
 * Keying the sheets preserves loaded images and bounds rapid switching to two layers. */
const Paper = memo(function Paper({ src, profile }: { src: string; profile: string }) {
  const [below, setBelow] = useState<string | null>(null);
  const [top, setTop] = useState(src);
  const face = useRef<HTMLDivElement>(null);
  const last = useRef(profile);
  if (top !== src) {
    setBelow(top);
    setTop(src);
  }
  useLayoutEffect(() => {
    const changed = profile !== last.current;
    last.current = profile;
    if (below === null) return;
    const rtl = document.documentElement.dir === "rtl";
    const animation = move(face.current, changed ? [
      { clipPath: rtl ? "inset(0 0 0 100%)" : "inset(0 100% 0 0)" },
      { clipPath: "inset(0 0 0 0)" },
    ] : [
      { clipPath: "circle(0% at 50% 50%)" }, { clipPath: "circle(72% at 50% 50%)" },
    ], changed ? 205 : 225);
    if (!animation) return setBelow(null);
    let current = true;
    const remove = () => { if (current) setBelow(null); };
    void animation.finished.then(remove, remove);
    return () => { current = false; animation.cancel(); };
  }, [below, profile, top]);
  return (
    <>
      {below !== null && <div key={below} aria-hidden className="pointer-events-none absolute inset-0 size-full"><Scene src={below} /></div>}
      <div key={top} ref={face} aria-hidden className="pointer-events-none absolute inset-0 size-full"><Scene src={top} /></div>
    </>
  );
});

// Mount only while this profile is waiting. A quick response never paints or announces a loader.
function Pending({ hasCard }: { hasCard: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  if (!slow) return null;
  return <span dir="auto" role="status" className={hasCard ? "cut-wait" : "cut-load"}>{t.cutout.loading}</span>;
}

export function Stage({ draft, preview, previous, failed, retry, active, show }: {
  draft: Draft;
  preview: DraftPreview | null;
  previous: CardFrame | null;
  failed: boolean;
  retry: () => void;
  active: string | null;
  show: (field: string, item?: PictureDrop) => void;
}) {
  const [theme, setTheme] = useState(initialTheme);
  const [view, setView] = useState<View>("friends");
  const [room, setRoom] = useState({ person: false, compact: false });
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState<"large" | "small" | null>(null);
  const frame = useRef<HTMLElement>(null);
  const { content, hits } = useHits();
  const [opened] = useState(Date.now);
  const proof = useRef<HTMLDivElement>(null);
  const shown = preview ?? previous;
  const profile = previous?.id ?? draft.profile.id;
  const last = useRef(profile);
  const src = shown?.rendered.large?.src || (previous ? "" : draft.activity.large.src);
  useLayoutEffect(() => {
    if (frame.current) unfoldArt(profile, frame.current);
    if (last.current !== profile) {
      last.current = profile;
      move(proof.current, [
        { transform: "translateY(6px)", opacity: .72 },
        { transform: "none", opacity: 1 },
      ], 205);
    }
  }, [profile]);
  const selected = useModel((m) => m.state.profile === profile);
  const since = useModel((m) => selected ? m.state.sinceMs : null);
  const dropped = useModel((m) => selected && !draft.dirty && m.state.confirmed ? m.state.droppedImages : undefined);
  const stopped = shown?.frozenAt ?? (!selected && draft.activity.timer.type === "none" ? opened : undefined);
  const sampleStart = previous?.id === draft.profile.id ? previous.rendered.startMs : null;
  const themeLabels = { ...t.settings.general.themes, ash: t.cutout.ash, onyx: t.cutout.onyx };
  const list = view === "list" || (room.compact && !expanded);
  const onPart = (field: string, item?: PictureDrop) => {
    if (room.compact) setExpanded(false);
    show(field, item);
  };

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const height = entry.contentRect.height;
      const person = height >= 548;
      // CSS chooses the dock from the workspace size, independently of the expanded card.
      const compact = getComputedStyle(entry.target).getPropertyValue("--compact").trim() === "1";
      setRoom((before) => before.person === person && before.compact === compact ? before : { person, compact });
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={frame}
      className="cut-stage"
      aria-label={t.card.label}
      data-expanded={room.compact && expanded || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        const small = (e.target as Element).closest("[data-drop-slot=small]");
        setDragging(small ? "small" : "large");
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(null);
        const item = droppedPicture(e.dataTransfer);
        const small = (e.target as Element).closest("[data-drop-slot=small]");
        if (item) onPart(small ? "small.src" : "large.src", item);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) setExpanded(false);
      }}
      onBlur={(e) => {
        if (room.compact && e.relatedTarget?.closest(".cut-desk")) setExpanded(false);
      }}
    >
      <Paper src={src} profile={profile} />
      <div className="cut-placement">
        <div className="cut-views" data-surface="">
          <Segmented<View>
            label={t.card.label}
            value={list ? "list" : view}
            onChange={(value) => {
              setView(value);
              setExpanded(room.compact && value !== "list");
              if (room.compact && value !== "list") frame.current?.parentElement?.scrollTo({ top: 0 });
            }}
            options={[
              { value: "friends", label: t.cutout.friends },
              { value: "me", label: t.cutout.me },
              { value: "list", label: t.cutout.list },
            ]}
          />
          <Menu
            align="end"
            trigger={
              <button type="button" className="cut-theme" title={themeLabels[theme]} aria-label={t.settings.general.theme + " · " + themeLabels[theme]}>
                {theme === "light" ? <SunIcon size={17} /> : <MoonIcon size={17} />}
              </button>
            }
            entries={themes.map((key) => ({
              label: themeLabels[key], current: key === theme,
              onClick: () => { localStorage.setItem(THEME, key); setTheme(key); },
            }))}
          />
        </div>
        <div ref={proof} className="cut-proof" dir="ltr" aria-busy={!preview && !failed}>
          {!preview && !failed && <Pending key={draft.profile.id} hasCard={!!previous} />}
          {failed && (
            <div dir="auto" role="status" className="cut-load">
              {t.cutout.previewFailed}
              <Button id="go-live-reason" onClick={retry}>{t.common.retry}</Button>
            </div>
          )}
          <div ref={content} inert={!!previous}>
            {shown && (
              <Discord
                activity={shown.rendered}
                createdMs={sampleStart ?? since ?? stopped ?? opened}
                frozenAt={stopped}
                dropped={previous ? undefined : dropped}
                theme={theme}
                viewer={view === "me" ? "me" : "friends"}
                surface={list ? "list" : "popout"}
                person={room.person && !list}
              />
            )}
          </div>
          {preview && hits.map(({ part, x, y, width, height }, i) => {
            const field = destination(part, draft, preview);
            const title = field === "kind" ? t.editor.activity : fieldName(field);
            const hint = part === "large" || part === "small" ? preview.rendered[part]?.text
              : part === "details" ? preview.rendered.detailsUrl : part === "state" ? preview.rendered.stateUrl
              : part.startsWith("buttons.") ? preview.rendered.buttons[Number(part.split(".")[1])]?.url : undefined;
            return (
              <button
                key={part + i} type="button" className="cut-hit" tabIndex={-1}
                data-pick={["kind", "large", "small", "party", "timer"].includes(part) || undefined}
                data-text={!/^(large|small|buttons\.)/.test(part) || undefined}
                data-circle={part === "small" && !!preview.rendered.large || undefined}
                data-linked={active === controlId(field) || active === controlId(field.replace(/\.label$/, ".url")) || undefined}
                title={hint || title}
                // For the pointer. The desk has the same fields with names and an order.
                aria-hidden
                style={{ left: x, top: y, width, height }}
                onPointerDown={(e) => e.preventDefault()}
                data-drop-slot={part === "large" || part === "small" ? part : undefined}
                data-dragging={part === dragging || undefined}
                onClick={() => onPart(field)}
              />
            );
          })}
        </div>
        {dragging ? (
          <span className="cut-tip" data-drop="">{dragging === "small" ? t.workshop.pictures.dropBadge : t.workshop.drop}</span>
        ) : shown && <span className="cut-tip" style={{ visibility: preview ? "visible" : "hidden" }} title={t.studio.previewNote}>
          <CursorIcon size={16} />
          {view === "me" && draft.activity.buttons.length ? t.editor.buttonsHidden : t.cutout.editPreview}
        </span>}
      </div>
    </section>
  );
}
