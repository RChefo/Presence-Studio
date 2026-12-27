import type { Activity } from "@bindings/Activity";
import { ArrowSquareOutIcon, ImageBrokenIcon, TrashIcon, WarningIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Art, artUrl, drawingOf, drawings } from "@/art";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { focusSoon, keepFocus } from "@/lib/focus";
import { cn } from "@/lib/cn";
import { type DiscordApp, discordApp, openLink } from "@/lib/native";
import { HOSTS, isLocal, uploadedAs, usePictures } from "@/lib/pictures";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Field, Hint, Input, Problem } from "@/ui/input";
import { Segmented } from "@/ui/segmented";
import { allowAssets, rememberAppName } from "@/discord/app";
import { Computer, droppedPicture, type PictureDrop, portal, UploadButton } from "./computer";
import type { Slot } from "./picture-crop";
import { UploadList } from "./picture-services";
import { useWebImage } from "./web-image";

type Tab = "ours" | "yours" | "address" | "file";
const tile =
  "picture-tile relative aspect-square overflow-hidden rounded-md bg-well outline-offset-2 hover:outline-2 hover:outline-edge aria-pressed:outline-2 aria-pressed:outline-ink";

interface Props {
  initial?: PictureDrop | null;
  title: string;
  slot: Slot;
  value: string;
  companion: string;
  profileId: string;
  /** The user's own Discord application, whose pictures can be used. Empty for most people. */
  appId: string;
  onClose: () => void;
  onPick: (src: string) => void;
}

export function ImageDialog({ open, ...props }: Props & { open: boolean }) {
  return (
    <Dialog open={open} onClose={props.onClose} title={props.title} className="picture-library max-w-[724px]"
      onClosed={() => keepFocus(`.cut-pair [data-slot="${props.slot}"]`)}>
      <Library {...props} open={open} />
    </Dialog>
  );
}

function Library({ title, slot, value, companion, profileId, appId, initial, open, onClose, onPick }: Props & { open: boolean }) {
  const [tab, setTab] = useState<Tab>(typeof initial === "string" ? "address" : "file");
  const [address, setAddress] = useState(typeof initial === "string" ? initial
    : value.startsWith("https://") && !drawingOf(value) && !uploadedAs(value) ? value : "");
  const [selection, setSelection] = useState<File | null>(initial && typeof initial !== "string" ? initial : null);
  const [version, setVersion] = useState(0);
  const [managing, setManaging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const p = t.workshop.pictures;
  const pick = (src: string) => {
    onPick(src);
    onClose();
  };
  const choose = () => picker.current?.click();
  const select = useCallback((item: File | string | null) => {
    setSelection(typeof item === "string" ? null : item);
    setVersion((n) => n + 1);
    setTab(typeof item === "string" ? "address" : "file");
    if (typeof item === "string") {
      setAddress(item);
      focusSoon("#image-url");
    } else if (!item) {
      focusSoon(() => root.current?.querySelector(".picture-drop"));
    }
  }, []);

  // The popup title and close control live outside the scrollable body. Accept a paste there too.
  useEffect(() => {
    const popup = root.current?.closest<HTMLElement>('[role="dialog"]');
    if (!popup || !open || managing) return;
    const paste = (e: ClipboardEvent) => {
      if (!e.clipboardData || e.defaultPrevented) return;
      const item = droppedPicture(e.clipboardData);
      if (!item || (typeof item === "string" && e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      select(item);
    };
    const over = (e: DragEvent) => {
      e.preventDefault();
      popup.dataset.over = "";
    };
    const leave = (e: DragEvent) => {
      if (!popup.contains(e.relatedTarget as Node | null)) delete popup.dataset.over;
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      delete popup.dataset.over;
      const item = e.dataTransfer && droppedPicture(e.dataTransfer);
      if (item) select(item);
    };
    document.addEventListener("paste", paste);
    popup.addEventListener("dragover", over);
    popup.addEventListener("dragleave", leave);
    popup.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("paste", paste);
      popup.removeEventListener("dragover", over);
      popup.removeEventListener("dragleave", leave);
      popup.removeEventListener("drop", drop);
    };
  }, [open, managing, select]);

  return (
    <div ref={root} data-picture-tab={tab}>
      <input ref={picker} type="file" tabIndex={-1} aria-label={t.workshop.chooseFile} hidden
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={(e) => {
          const next = e.target.files?.[0];
          if (next) select(next);
          e.target.value = "";
        }}
      />
      {selection ? (
        <Computer key={version} file={selection} slot={slot} companion={companion}
          onBack={() => select(null)} onReplace={choose} onPick={pick} />
      ) : (
        <>
          <Segmented<Tab>
            label={title}
            value={tab}
            onChange={setTab}
            options={[
              { value: "file", label: t.workshop.computer },
              { value: "ours", label: t.images.ours },
              { value: "address", label: t.images.address },
              ...(appId ? [{ value: "yours" as const, label: t.workshop.ownPictures }] : []),
            ]}
            className="picture-tabs mb-4"
          />
          {tab === "file" && (
            <div className="grid min-w-0 gap-4">
              <UploadButton choose={choose} />
              <Recent value={value} onPick={pick} select={select} manage={() => setManaging(true)} />
              {value && (
                <Button variant="quiet" className="justify-self-start" onClick={() => pick("")}>
                  <TrashIcon />{p.removeSlot}
                </Button>
              )}
            </div>
          )}
          {tab === "ours" && (
            <>
              <Hint className="mb-3">{t.images.oursHint}</Hint>
              <div className="grid grid-cols-5 gap-2 tight:grid-cols-[repeat(auto-fill,minmax(76px,1fr))]">
                {drawings.map((name) => (
                  <button key={name} type="button" aria-label={name} aria-pressed={value === artUrl(name)} onClick={() => pick(artUrl(name))} className={tile}>
                    <Art name={name} />
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === "yours" && appId && <Assets key={appId} appId={appId} value={value} onPick={pick} />}
          {tab === "address" && <Address key={version} value={address} onPick={pick} />}
          <UploadList open={managing} onClose={() => {
            setManaging(false);
            keepFocus(".picture-library .picture-drop");
          }} current={{
            id: profileId, large: slot === "large" ? value : companion, small: slot === "small" ? value : companion,
          }} />
        </>
      )}
    </div>
  );
}

function Recent({ value, onPick, select, manage }: {
  value: string;
  onPick: (src: string) => void;
  select: (item: string) => void;
  manage: () => void;
}) {
  const profiles = useModel((m) => m.library.profiles);
  const { items } = usePictures();
  const used = useMemo(() => {
    const all = profiles.flatMap(({ activity: a }: { activity: Activity }) => [a.large.src, a.small.src]);
    const uploaded = new Set(items.map((picture) => picture.url));
    return [...new Set(all)].filter((src) => src.startsWith("https://") && !drawingOf(src) && !uploaded.has(src)).slice(0, 10);
  }, [profiles, items]);
  if (!used.length && !items.length) return null;
  const p = t.workshop.pictures;
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between">
        <h3 className="font-semibold">{t.images.recent}</h3>
        {!!items.length && <Button variant="quiet" onClick={manage}>{p.manage}</Button>}
      </div>
      <div className="picture-recents">
        {items.map((item, i) => (
          <button key={item.id} type="button" data-upload-id={item.id}
            aria-label={isLocal(item.url) ? p.itemHere(i + 1) : p.item(i + 1, HOSTS[item.host].name)} aria-pressed={item.url === value}
            className={cn(tile, "picture-checks")} onClick={() => onPick(item.url)}>
            <img src={item.thumb} alt="" className="size-full object-cover" loading="lazy" draggable={false} />
          </button>
        ))}
        {used.map((src) => (
          <UsedImage key={src} src={src} chosen={src === value} onPick={() => onPick(src)} retry={() => select(src)} />
        ))}
      </div>
    </section>
  );
}

function UsedImage({ src, chosen, onPick, retry }: { src: string; retry: () => void; chosen: boolean; onPick: () => void }) {
  const image = useWebImage(src);
  return (
    <button
      type="button"
      aria-label={image.broken ? `${t.card.imageProblem} · ${t.common.retry} · ${src}` : src}
      title={image.broken ? t.common.retry + " · " + src : src}
      aria-pressed={chosen}
      onClick={image.good ? onPick : retry}
      className={cn(tile, "group grid justify-items-center", image.broken && "content-center")}
    >
      {image.broken ? (
        <>
          <WarningIcon weight="fill" size={20} className="text-bad" />
          <span className="hidden text-xs font-semibold group-hover:block group-focus-visible:block">{t.common.retry}</span>
        </>
      ) : <img {...image.props} loading="lazy" className="size-full object-cover" />}
    </button>
  );
}

function Assets({ appId, value, onPick }: { appId: string; value: string; onPick: (src: string) => void }) {
  const [app, setApp] = useState<DiscordApp | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [key, setKey] = useState(value.includes("://") ? "" : value);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (!request) return;
    let active = true;
    setState("loading");
    void discordApp(appId, true).then((found) => {
      if (!active) return;
      allowAssets(appId);
      rememberAppName(appId, found.name);
      setApp(found);
      setState("idle");
    }, () => { if (active) setState("failed"); });
    return () => { active = false; };
  }, [appId, request]);
  return (
    <div className="grid gap-4">
      <Hint>{t.images.yoursHint}</Hint>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" busy={state === "loading"} onClick={() => setRequest((n) => n + 1)}>
          {state === "failed" ? t.common.retry : t.images.load}
        </Button>
        <Button variant="quiet" onClick={() => openLink(portal(appId))}>
          {t.images.openPortal}
          <ArrowSquareOutIcon />
        </Button>
      </div>
      {state === "loading" && <p role="status" className="text-sm text-ink-2">{t.images.load}…</p>}
      {state === "failed" && <Problem>{t.workshop.pictureError}</Problem>}
      {app && !app.assets.length && <p className="text-ink-2">{t.workshop.noPictures}</p>}
      {!!app?.assets.length && (
        <div className="grid grid-cols-6 gap-3 tight:grid-cols-[repeat(auto-fill,minmax(76px,1fr))]">
          {app.assets.map((a) => (
            <button key={a.id} type="button" aria-pressed={a.name === value} onClick={() => onPick(a.name)} className="group min-w-0 text-start">
              <span className={cn(tile, "block group-hover:outline-2 group-hover:outline-edge")}>
                <img src={`https://cdn.discordapp.com/app-assets/${appId}/${a.id}.png?size=128`} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
              </span>
              <span className="mt-1 block truncate text-xs text-ink-2">{a.name}</span>
            </button>
          ))}
        </div>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) onPick(key.trim().toLowerCase());
        }}
      >
        <Field label={t.images.keyLabel} htmlFor="image-key" className="min-w-[min(100%,12rem)] flex-1">
          <Input id="image-key" value={key} onChange={(e) => setKey(e.target.value)} />
        </Field>
        <Button type="submit" disabled={!key.trim()}>
          {t.images.use}
        </Button>
      </form>
    </div>
  );
}

/** The longest address Discord takes for an image. */
const IMAGE_MAX = 300;

function Address({ value, onPick }: { value: string; onPick: (src: string) => void }) {
  const [text, setText] = useState(value);
  const [touched, setTouched] = useState(false);
  const url = text.trim();
  const address = /^https:\/\/[^\s/]+\.[^\s]+$/.test(url);
  const long = address && sentLength(url) > IMAGE_MAX;
  const good = address && !long;
  // Every letter is another address, so wait until the typing stops.
  const [asked, setAsked] = useState(good ? url : null);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(good ? url : null), 400);
    return () => clearTimeout(timer);
  }, [good, url]);
  const image = useWebImage(asked);
  const broken = image.broken && asked === url;
  const problem = long ? t.issues.tooLongToSend(String(IMAGE_MAX)) : touched && !address ? t.issues.badUrl : broken ? t.images.notLoaded : undefined;
  return (
    <form
      className="mx-auto grid w-full max-w-lg gap-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (good) onPick(url);
      }}
    >
      <Field label={t.images.addressLabel} htmlFor="image-url" hint={t.images.addressHint} problem={problem}>
        <Input
          id="image-url"
          type="url"
          dir="ltr"
          placeholder="https://"
          value={text}
          aria-invalid={!!problem || undefined}
          aria-describedby={cn("image-url-hint", problem && "image-url-problem")}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => setTouched(!!text)}
        />
      </Field>
      {asked && (
        <div className="grid size-44 place-items-center overflow-hidden rounded-lg bg-well">
          {image.broken ? <ImageBrokenIcon className="size-8 text-bad" /> : <img key={asked} {...image.props} className="size-full object-cover" />}
        </div>
      )}
      <Button type="submit" variant={broken ? undefined : "primary"} className="justify-self-start">
        {broken ? t.images.useAnyway : t.images.use}
      </Button>
    </form>
  );
}

/** The length Discord sees. The engine writes what is not plain ASCII as `%xx`. */
const sentLength = (url: string) => new TextEncoder().encode(url).reduce((n, byte) => n + (byte < 128 ? 1 : 3), 0);
