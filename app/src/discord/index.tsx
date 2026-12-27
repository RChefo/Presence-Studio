import "./discord.css";
import type { Rendered } from "@bindings/Rendered";
import type { RenderedImage } from "@bindings/RenderedImage";
import { type ReactNode, useState } from "react";
import { Art, drawingOf } from "@/art";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { isLocal, useLocalPicture } from "@/lib/pictures";
import { useNow } from "@/lib/time";
import { useAsset, useOwnName } from "./app";
import { SIGN, Sign } from "./icons";
import { arrange, type DiscordTheme, type Line, listText, type Surface, time, VERB, type Viewer } from "./layout";

export type { DiscordTheme, Part, Surface, Viewer } from "./layout";

export interface DiscordProps {
  /** Exactly what the engine sends, or would send. */
  activity: Rendered;
  surface?: Surface;
  theme?: DiscordTheme;
  viewer?: Viewer;
  /** Banner, picture and name around the card. */
  person?: boolean;
  /** When the activity appeared, or would appear. */
  createdMs: number;
  /** Show timers as they are at this moment. */
  frozenAt?: number;
  /** Images Discord did not accept. */
  dropped?: string[];
  className?: string;
}

/** An activity the way Discord draws it. Sizes, order and wording are Discord's, not ours. */
export function Discord({ activity, surface = "popout", theme = "dark", viewer = "friends", person, createdMs, frozenAt, dropped = [], className }: DiscordProps) {
  const appName = useOwnName(activity.appId);
  const user = useUser();
  const card = <Card {...{ activity, appName, viewer, createdMs, frozenAt, dropped }} inside={surface === "profile"} />;
  return (
    // Discord's own window always reads from left to right, in every language.
    <div dir="ltr" data-theme-of={theme} data-surface={surface} className={cn("dc", className)} role="group" aria-label={t.card.label}>
      {surface === "list" ? (
        <div className="dc-list">
          <div className="dc-member">
            <Avatar user={user} />
            <span>
              <div className="dc-user dc-cut">{user.name}</div>
              <div className="dc-doing">
                <Sign name={SIGN[activity.kind]} />
                <Words line={listText(activity, appName)} />
              </div>
            </span>
          </div>
        </div>
      ) : surface === "profile" ? (
        <div className="dc-profile">
          <p className="dc-current">Current activity</p>
          {card}
        </div>
      ) : (
        <div className="dc-popout">
          {person && (
            <div className="dc-person">
              <div className="dc-banner" style={{ background: user.color }} />
              <Avatar user={user} />
              <p className="dc-name dc-cut">{user.name}</p>
              <p className="dc-user dc-cut">{user.handle}</p>
            </div>
          )}
          <div className="dc-body">{card}</div>
        </div>
      )}
    </div>
  );
}

function Card({ activity, appName, viewer, createdMs, frozenAt, dropped, inside }: {
  activity: Rendered; appName: string; viewer: Viewer; createdMs: number; frozenAt?: number; dropped: string[]; inside: boolean;
}) {
  const l = arrange(activity, appName, viewer);
  const buttons = l.buttons.length > 0 && (
    <div className="dc-buttons">
      {l.buttons.map((label, i) => (
        <span key={i} data-part={`buttons.${i}`} title={activity.buttons[i]?.url} className="dc-button dc-cut">{label}</span>
      ))}
    </div>
  );
  const clocks = { activity, createdMs };
  return (
    <div className="dc-card">
      <div className="dc-head">
        <span data-part="kind" className="dc-cut">{l.header}</span>
        <Sign name="more" />
      </div>
      <div className="dc-row">
        <div className={cn("dc-art", l.small && "dc-both")}>
          <div className="dc-large" data-part={l.large === "small" ? "small" : "large"}>
            <Picture image={l.large === "icon" ? null : activity[l.large]} appId={activity.appId} broken={dropped.includes(`${l.large}_image`)} />
          </div>
          {l.small && (
            <div className="dc-small" data-part="small">
              <Picture image={activity.small} appId={activity.appId} broken={dropped.includes("small_image")} />
            </div>
          )}
        </div>
        <div className="dc-details">
          <div>
            <Words line={l.title} className="dc-title" />
            {l.lines.map((line) => <Words key={line.part} line={line} />)}
          </div>
          {frozenAt === undefined ? <Running {...clocks} {...l} /> : <Badges {...clocks} {...l} now={frozenAt} />}
          {inside && buttons}
        </div>
      </div>
      {!inside && buttons}
    </div>
  );
}

const Words = ({ line, className }: { line: Line; className?: string }) => (
  <div data-part={line.part} title={line.url ?? undefined} className={cn("dc-cut", className)}>{line.text}</div>
);

interface BadgesProps { activity: Rendered; createdMs: number; party: string | null; episode: string | null }
const Running = (props: BadgesProps) => <Badges {...props} now={useNow()} />;
function Badges({ activity, createdMs, party, episode, now }: BadgesProps & { now: number }) {
  const c = time(activity, createdMs, now);
  if (c.type === "bar")
    return (
      <div className="dc-bar" data-part="timer">
        <span className="dc-time">{c.done}</span>
        <i><b style={{ width: `${c.part * 100}%` }} /></i>
        <span className="dc-time">{c.total}</span>
      </div>
    );
  return (
    <div className="dc-badges">
      {party && <div className="dc-badge" data-part="party"><Sign name="group" /><span className="dc-cut">{party}</span></div>}
      <div className="dc-badge" data-part="timer"><Sign name={c.down ? "hourglass" : SIGN[activity.kind]} /><span className="dc-time">{c.text}</span></div>
      {episode && <div className="dc-badge"><Sign name="tv" /><span>{episode}</span></div>}
    </div>
  );
}

/** Web addresses load as they are. A plain name is an image of the Discord application. */
function Picture({ image, appId, broken }: { image: RenderedImage | null; appId: string; broken: boolean }) {
  const source = image?.src ?? "";
  const drawing = drawingOf(source);
  const web = source.startsWith("https://");
  const local = useLocalPicture(source);
  const asset = useAsset(appId, web || drawing || isLocal(source) ? null : source);
  const [failed, setFailed] = useState("");
  const src = web ? source : local ?? asset;
  let picture: ReactNode;
  if (drawing && !broken) picture = <Art name={drawing} />;
  else if (src && src !== failed && !broken) picture = <img src={src} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setFailed(src)} />;
  else picture = <span className="dc-unknown"><Sign name="controller" /></span>;
  return <div role="img" aria-label={image?.text ?? t.card.picture} title={image?.text ?? undefined} style={{ height: "100%" }}>{picture}</div>;
}

interface User { name: string; handle: string; color: string }
function useUser(): User {
  const connection = useModel((m) => m.state.connection);
  if (connection.type !== "connected") return { name: t.card.you, handle: t.card.you.toLowerCase(), color: "#5865f2" };
  const { global_name, username } = connection.user;
  return { name: global_name || username, handle: username, color: "#5865f2" };
}
const Avatar = ({ user }: { user: User }) => (
  <span aria-hidden className="dc-avatar" style={{ background: user.color }}>
    {[...user.name][0]?.toUpperCase()}
    <span className="dc-status" />
  </span>
);

/** "Playing Example", as Discord says it when it reads the row aloud. */
export const spoken = (a: Rendered, appName: string) => `${VERB[a.kind]} ${listText(a, appName).text}`;
