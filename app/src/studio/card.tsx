import type { Rendered } from "@bindings/Rendered";
import type { RenderedImage } from "@bindings/RenderedImage";
import { ImageBrokenIcon, ImageIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import { Art, drawingOf } from "@/art";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { discordApp } from "@/lib/native";
import { clock, useNow } from "@/lib/time";
import { Tooltip } from "@/ui/tooltip";

/**
 * How others see an activity. Order and wording follow what Discord does (docs/research/discord.md,
 * 3.3); the look is ours on purpose, so nobody mistakes it for Discord itself.
 */
export function PresenceCard({ activity, frozenAt, dropped = [], brief }: {
  activity: Rendered;
  /** Show timers as they are at this moment. */
  frozenAt?: number;
  dropped?: string[];
  /** Something more important than timer and buttons needs the room below. */
  brief?: boolean;
}) {
  const own = useAppName(activity.appId);
  const name = activity.name ?? own ?? <em className="text-lg leading-tight font-medium text-ink-3 not-italic">{t.card.ownName}</em>;
  const playing = activity.kind === "playing";
  const title = playing ? name : (activity.details ?? name);
  const party = activity.party && (
    <span className="text-ink-2">
      {" "}
      <bdi>{t.card.party(activity.party.size, activity.party.max)}</bdi>
    </span>
  );
  const bar = !playing && activity.kind !== "competing" && activity.startMs !== null && activity.endMs !== null;

  return (
    <div className="grid shrink-0 grid-cols-[minmax(0,1fr)] content-start flow:pb-2.5">
      <p className="mb-2 truncate text-sm font-semibold text-ink-2 short:mb-1">
        {playing ? t.kind.playing : <Verb kind={activity.kind} name={name} />}
      </p>
      <div className={cn("grid items-center gap-[18px]", activity.large ? "grid-cols-[var(--art)_minmax(0,1fr)]" : "min-h-(--art)", "[--art:116px] short:gap-4 short:[--art:80px] low:gap-3 low:[--art:56px]")}>
        {activity.large && (
          <div className="relative aspect-square">
            <Picture image={activity.large} appId={activity.appId} broken={dropped.includes("large_image")} />
            {activity.small && (
              <div className="absolute -end-1.5 -bottom-1.5 size-8 overflow-hidden rounded-md border-3 border-glass bg-glass short:size-7">
                <Picture image={activity.small} appId={activity.appId} broken={dropped.includes("small_image")} small />
              </div>
            )}
          </div>
        )}
        <div className="min-w-0 text-body short:text-md">
          <p dir="auto" className="mb-[3px] line-clamp-2 wrap-anywhere text-xl font-bold tracking-[-0.01em] short:text-lg">
            {title}
          </p>
          {playing && activity.details && <Line url={activity.detailsUrl}>{activity.details}</Line>}
          {(activity.state || party) && (
            <Line url={activity.stateUrl}>
              {activity.state}
              {party}
            </Line>
          )}
          {!playing && activity.large?.text && <Line>{activity.large.text}</Line>}
          <div className={cn(brief && "low:hidden flow:block")}>
            <Timer start={activity.startMs} end={activity.endMs} bar={bar} frozenAt={frozenAt} />
          </div>
        </div>
      </div>
      {activity.buttons.length > 0 && (
        <div className={cn("mt-3 grid auto-cols-fr grid-flow-col gap-2 short:mt-2 low:mt-1.5", brief && "low:hidden flow:grid")}>
          {activity.buttons.map((b, i) => (
            <Tooltip key={i} text={b.url}>
              <span dir="auto" className="h-[26px] truncate rounded-md bg-key-lo px-2 text-center text-sm leading-[26px] font-semibold low:h-6 low:leading-6 light:bg-rule/60">
                {b.label}
              </span>
            </Tooltip>
          ))}
        </div>
      )}
    </div>
  );
}

function Verb({ kind, name }: { kind: Rendered["kind"]; name: ReactNode }) {
  const [before, after] = t.verb[kind]("\0").split("\0");
  return (
    <>
      {before}
      {name}
      {after}
    </>
  );
}

function Line({ children, url }: { children: ReactNode; url?: string | null }) {
  const text = (
    <p dir="auto" className={cn("truncate", url && "underline decoration-edge underline-offset-3")}>
      {children}
    </p>
  );
  return url ? <Tooltip text={url}>{text}</Tooltip> : text;
}

function Timer({ start, end, bar, frozenAt }: { start: number | null; end: number | null; bar: boolean; frozenAt?: number }) {
  if (start === null && end === null) return null;
  return frozenAt === undefined ? <Running start={start} end={end} bar={bar} /> : <Time at={frozenAt} start={start} end={end} bar={bar} />;
}
function Running(props: { start: number | null; end: number | null; bar: boolean }) {
  return <Time at={useNow()} {...props} />;
}
function Time({ at, start, end, bar }: { at: number; start: number | null; end: number | null; bar: boolean }) {
  if (bar && start !== null && end !== null) {
    const total = (end - start) / 1000;
    const done = Math.min(Math.max((at - start) / 1000, 0), total);
    return (
      <div className="nums mt-1 grid grid-cols-[auto_1fr_auto] items-center gap-2 text-sm text-ink-2">
        <span>{clock(done)}</span>
        <span className="h-1 overflow-hidden bg-rule">
          <span className="block h-full origin-left bg-ink rtl:origin-right" style={{ transform: `scaleX(${done / total})` }} />
        </span>
        <span>{clock(total)}</span>
      </div>
    );
  }
  const text = end !== null ? t.card.left(clock((end - at) / 1000)) : t.card.elapsed(clock((at - (start ?? at)) / 1000));
  return <p className="nums truncate text-ink-2">{text}</p>;
}

/** Images on the web are loaded as they are. A plain name is an image of the Discord application. */
function Picture({ image, appId, broken, small }: { image: RenderedImage; appId: string; broken: boolean; small?: boolean }) {
  const drawing = drawingOf(image.src);
  const web = image.src.startsWith("https://");
  const asset = useAsset(appId, web || drawing ? null : image.src);
  const [failed, setFailed] = useState<string | null>(null);
  const src = web ? image.src : asset;
  const bad = broken || (src !== null && failed === src);

  let picture: ReactNode;
  if (bad) picture = <Empty icon={<ImageBrokenIcon className={small ? "size-4" : "size-8"} />} text={small ? "" : t.card.imageProblem} bad />;
  else if (drawing) picture = <Art name={drawing} />;
  else if (src)
    picture = (
      <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} className="size-full object-cover" draggable={false} />
    );
  else picture = <Empty icon={<ImageIcon className={small ? "size-4" : "size-7"} />} text={small ? "" : image.src} />;
  return (
    <Tooltip text={bad ? t.card.imageProblem : image.text}>
      <div role="img" aria-label={image.text ?? image.src} className="size-full overflow-hidden">
        {picture}
      </div>
    </Tooltip>
  );
}
function Empty({ icon, text, bad }: { icon: ReactNode; text: string; bad?: boolean }) {
  return (
    <span className={cn("grid size-full place-content-center justify-items-center gap-1 bg-panel p-1.5 text-center text-xs text-ink-2", bad && "text-bad")}>
      {icon}
      {text && <span className="line-clamp-3 wrap-anywhere">{text}</span>}
    </span>
  );
}

/** Names and images that Discord told us earlier. Nothing is asked here without a click. */
const NAMES = "app-names";
export function rememberAppName(id: string, name: string) {
  const all = JSON.parse(localStorage.getItem(NAMES) ?? "{}");
  localStorage.setItem(NAMES, JSON.stringify({ ...all, [id]: name }));
  dispatchEvent(new Event("app-names"));
}
export function useAppName(id: string): string | null {
  const read = () => JSON.parse(localStorage.getItem(NAMES) ?? "{}")[id] ?? null;
  const [name, setName] = useState<string | null>(read);
  useEffect(() => {
    const update = () => setName(read());
    update();
    addEventListener("app-names", update);
    return () => removeEventListener("app-names", update);
  }, [id]);
  return name;
}
const asked = new Set<string>();
export const allowAssets = (id: string) => asked.add(id);
function useAsset(appId: string, key: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!key || !asked.has(appId)) return;
    let on = true;
    discordApp(appId).then(
      (app) => {
        const asset = app.assets.find((a) => a.name === key);
        if (on && asset) setSrc(`https://cdn.discordapp.com/app-assets/${appId}/${asset.id}.png?size=256`);
      },
      () => {},
    );
    return () => void (on = false);
  }, [appId, key]);
  return src;
}

/** The same activity as it appears next to a name in a list. */
export function CompactCard({ activity }: { activity: Rendered }) {
  const own = useAppName(activity.appId);
  const connection = useModel((m) => m.state.connection);
  const user = connection.type === "connected" ? connection.user.global_name || connection.user.username : t.card.you;
  const name = activity.name ?? own ?? t.card.ownName;
  const line =
    (activity.display === "details" && activity.details) || (activity.display === "state" && activity.state) || null;
  return (
    <div className={cn("mt-auto -mx-[18px] flex shrink-0 items-center gap-2.5 bg-panel px-[18px] py-1.5 text-sm leading-[1.3] short:py-1", activity.buttons.length > 0 && "low:hidden flow:flex")}>
      <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md bg-key font-bold">
        {[...user][0]?.toUpperCase()}
      </span>
      <span className="me-auto grid min-w-0">
        <span className="truncate font-semibold">{user}</span>
        <span dir="auto" className="truncate text-ink-2">
          {line ? t.verb[activity.kind](line) : <Verb kind={activity.kind} name={<b className="font-semibold text-ink">{name}</b>} />}
        </span>
      </span>
      {activity.large && (
        <span className="size-7 shrink-0">
          <Picture image={{ ...activity.large, text: null }} appId={activity.appId} broken={false} small />
        </span>
      )}
    </div>
  );
}
