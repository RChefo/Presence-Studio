import type { Activity } from "@bindings/Activity";
import { ArrowSquareOutIcon, ImageBrokenIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { Art, artUrl, drawingOf, drawings } from "@/art";
import { go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { type DiscordApp, discordApp, openLink } from "@/lib/native";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Field, Hint, Input, Problem } from "@/ui/input";
import { Segmented } from "@/ui/segmented";
import { allowAssets, rememberAppName } from "./card";
import { useWebImage } from "./web-image";

type Tab = "ours" | "yours" | "address";
const tile =
  "relative aspect-square overflow-hidden bg-well outline-offset-2 hover:outline-2 hover:outline-edge aria-pressed:outline-2 aria-pressed:outline-ink";

interface Props {
  title: string;
  value: string;
  /** Application whose images can be used. Empty when none is known. */
  appId: string;
  onClose: () => void;
  onPick: (src: string) => void;
}

/** The image library: our drawings, the application's own images, any public address, and what is in use. */
export function ImageDialog({ open, ...props }: Props & { open: boolean }) {
  return (
    <Dialog open={open} onClose={props.onClose} title={props.title} className="h-[560px] max-w-2xl">
      <Library {...props} />
    </Dialog>
  );
}

function Library({ title, value, appId, onClose, onPick }: Props) {
  const [tab, setTab] = useState<Tab>("ours");
  const pick = (src: string) => {
    onPick(src);
    onClose();
  };
  return (
    <>
      <Segmented
        label={title}
        value={tab}
        onChange={setTab}
        options={[
          { value: "ours", label: t.images.ours },
          { value: "yours", label: t.images.yours },
          { value: "address", label: t.images.address },
        ]}
        className="mb-4"
      />
      {tab === "ours" && (
        <>
          <Used value={value} onPick={pick} />
          <Hint className="mb-3">{t.images.oursHint}</Hint>
          <div className="grid grid-cols-5 gap-3 tight:grid-cols-[repeat(auto-fill,minmax(76px,1fr))] tight:gap-2">
            {drawings.map((name) => (
              <button key={name} type="button" aria-label={name} aria-pressed={value === artUrl(name)} onClick={() => pick(artUrl(name))} className={tile}>
                <Art name={name} />
              </button>
            ))}
          </div>
        </>
      )}
      {tab === "yours" && <Assets appId={appId} value={value} onPick={pick} />}
      {tab === "address" && <Address value={value.startsWith("https://") && !drawingOf(value) ? value : ""} onPick={pick} />}
    </>
  );
}

function Used({ value, onPick }: { value: string; onPick: (src: string) => void }) {
  const profiles = useModel((m) => m.library.profiles);
  const used = useMemo(() => {
    const all = profiles.flatMap(({ activity: a }: { activity: Activity }) => [a.large.src, a.small.src]);
    return [...new Set(all)].filter((src) => src.startsWith("https://") && !drawingOf(src)).slice(0, 10);
  }, [profiles]);
  if (!used.length) return null;
  return (
    <>
      <h3 className="mb-2 text-sm font-medium text-ink-2">{t.images.recent}</h3>
      <div className="mb-5 grid grid-cols-10 gap-2 tight:grid-cols-[repeat(auto-fill,minmax(44px,1fr))]">
        {used.map((src) => (
          <UsedImage key={src} src={src} chosen={src === value} onPick={() => onPick(src)} />
        ))}
      </div>
    </>
  );
}

function UsedImage({ src, chosen, onPick }: { src: string; chosen: boolean; onPick: () => void }) {
  const image = useWebImage(src);
  return (
    <button
      type="button"
      aria-label={image.broken ? `${src}. ${t.card.imageProblem}` : src}
      title={image.broken ? t.card.imageProblem : undefined}
      aria-pressed={chosen}
      onClick={onPick}
      className={cn(tile, "grid place-items-center")}
    >
      {image.broken ? <ImageBrokenIcon className="size-6 text-bad" /> : <img {...image.props} loading="lazy" className="size-full object-cover" />}
    </button>
  );
}

function Assets({ appId, value, onPick }: { appId: string; value: string; onPick: (src: string) => void }) {
  const [app, setApp] = useState<DiscordApp | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [key, setKey] = useState(value.includes("://") ? "" : value);
  if (!appId)
    return (
      <div className="grid justify-items-start gap-3">
        <p className="text-ink-2">{t.images.needsApp}</p>
        <Button variant="primary" onClick={() => go("settings", "discord")}>
          {t.connection.setAppId}
        </Button>
      </div>
    );
  const load = async () => {
    setState("loading");
    try {
      const found = await discordApp(appId, true);
      allowAssets(appId);
      rememberAppName(appId, found.name);
      setApp(found);
      setState("idle");
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="grid gap-4">
      <Hint>{t.images.yoursHint}</Hint>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" busy={state === "loading"} onClick={load}>
          {t.images.load}
        </Button>
        <Button variant="quiet" onClick={() => openLink(`https://discord.com/developers/applications/${appId}/rich-presence/assets`)}>
          {t.images.openPortal}
          <ArrowSquareOutIcon />
        </Button>
      </div>
      {state === "failed" && <Problem>{t.images.failed}</Problem>}
      {app && !app.assets.length && <p className="text-ink-2">{t.images.noneUploaded}</p>}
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
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) onPick(key.trim().toLowerCase());
        }}
      >
        <Field label={t.images.keyLabel} htmlFor="image-key" className="flex-1">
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
      className="grid gap-4"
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
          placeholder="https://"
          value={text}
          aria-invalid={!!problem || undefined}
          aria-describedby={cn("image-url-hint", problem && "image-url-problem")}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => setTouched(!!text)}
        />
      </Field>
      {asked && (
        <div className="grid size-32 place-items-center bg-well">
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
