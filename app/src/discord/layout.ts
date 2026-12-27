import type { ActivityKind } from "@bindings/ActivityKind";
import type { Party } from "@bindings/Party";
import type { Rendered } from "@bindings/Rendered";
import { clock } from "@/lib/time";

/**
 * What Discord does with an activity. The rules are
 * listed in docs/research/discord-rendering.md. English on purpose: these are Discord's words.
 */

/** Which place in Discord is shown. */
export type Surface = "popout" | "profile" | "list";
/** Discord hides the buttons from the person they belong to. */
export type Viewer = "friends" | "me";
export type DiscordTheme = "dark" | "light" | "ash" | "onyx";

/** A visible part, named after the field that fills it. */
export type Part = "kind" | "name" | "details" | "state" | "large" | "large.text" | "small" | "timer" | "party" | `buttons.${number}`;

export interface Line {
  part: Part;
  text: string;
  url: string | null;
}
export interface Layout {
  header: string;
  title: Line;
  lines: Line[];
  party: string | null;
  buttons: string[];
  /** A small image alone takes the large place, as long as the application has no icon of its own. */
  small: boolean;
  large: "large" | "small" | "icon";
  episode: string | null;
}

export const VERB: Record<ActivityKind, string> = { playing: "Playing", listening: "Listening to", watching: "Watching", competing: "Competing in" };

export function partyText(state: string | null, party: Party | null): string | null {
  if (!party) return null;
  const count = party.max ? `${party.size} of ${party.max}` : `${party.size}`;
  return state ? `${state} (${count})` : count;
}

export function arrange(a: Rendered, appName: string, viewer: Viewer = "friends"): Layout {
  const playing = a.kind === "playing";
  const name: Line = { part: "name", text: a.name ?? appName, url: null };
  const details: Line | null = a.details ? { part: "details", text: a.details, url: a.detailsUrl } : null;
  const state: Line | null = a.state ? { part: "state", text: a.state, url: a.stateUrl } : null;
  const caption: Line | null = a.large?.text ? { part: "large.text", text: a.large.text, url: null } : null;
  const party = playing ? partyText(a.state, a.party) : null;
  // Only "Playing" keeps the name as its title. The others move it into the header, if there is something to replace it.
  const lines = playing ? [details, party ? null : state] : [state, a.kind === "watching" ? null : caption];
  return {
    header: playing || !details ? VERB[a.kind] : `${VERB[a.kind]} ${name.text}`,
    title: playing || !details ? name : details,
    lines: lines.filter((l) => l !== null),
    party,
    buttons: viewer === "me" ? [] : a.buttons.map((b) => b.label),
    small: !!a.small && !!a.large,
    large: a.large ? "large" : a.small ? "small" : "icon",
    episode: a.kind === "watching" ? episode(a.large?.text ?? null) : null,
  };
}

function episode(text: string | null) {
  const found = text && /season\s+(\d+)\D+episode\s+(\d+)/i.exec(text);
  return found ? `S${found[1]}E${found[2]}` : null;
}

/** The member list has one line, without "Playing" in front of it. */
export function listText(a: Rendered, appName: string): Line {
  if (a.display === "details" && a.details) return { part: "details", text: a.details, url: null };
  if (a.display === "state" && a.state) return { part: "state", text: a.state, url: null };
  return { part: "name", text: a.name ?? appName, url: null };
}

export type Clock =
  | { type: "text"; text: string; down: boolean }
  | { type: "bar"; done: string; total: string; part: number };

const padded = (seconds: number) => {
  const text = clock(seconds);
  return text.length === 4 || text.length === 7 ? `0${text}` : text;
};

/**
 * Time on the card. Without a start Discord counts from the moment the activity appeared, so a
 * timer shows up even if none was sent.
 */
export function time(a: Rendered, createdMs: number, now: number): Clock {
  const { startMs: start, endMs: end } = a;
  if (start !== null && end !== null && (a.kind === "listening" || a.kind === "watching")) {
    const total = Math.max((end - start) / 1000, 0);
    const done = Math.min(Math.max((now - start) / 1000, 0), total);
    return { type: "bar", done: padded(done), total: padded(total), part: total ? done / total : 0 };
  }
  const from = start ?? createdMs;
  const down = end !== null && end > createdMs && end > now && a.kind !== "listening";
  return { type: "text", down, text: clock((down ? end - now : Math.min(now, end ?? now) - from) / 1000) };
}
