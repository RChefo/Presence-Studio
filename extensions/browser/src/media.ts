import type { Page, Playback } from "./protocol.ts";

export type Player = Pick<
  HTMLMediaElement,
  "currentTime" | "duration" | "ended" | "loop" | "muted" | "paused" | "playbackRate" | "readyState"
>;

/** Silent loops are decoration. */
const isPlaying = (m: Player) => !m.paused && !m.ended && m.readyState > 1 && !(m.muted && m.loop);

const length = (m: Player) => (Number.isFinite(m.duration) ? m.duration : Infinity);

/** With several at once: the one that can be heard, then the longest. */
export function mainPlayer<T extends Player>(players: Iterable<T>): T | undefined {
  return [...players].filter(isPlaying).sort((a, b) => Number(a.muted) - Number(b.muted) || length(b) - length(a))[0];
}

/** Start and end as clock times. A live stream has neither, and nothing is made up for it. */
export function playbackOf(m: Player, now: number): Playback | undefined {
  if (!Number.isFinite(m.duration) || m.duration <= 0 || !(m.playbackRate > 0)) return undefined;
  // At double speed the clock runs half as long.
  const startMs = Math.round(now - (m.currentTime * 1000) / m.playbackRate);
  return { startMs, endMs: startMs + Math.round((m.duration * 1000) / m.playbackRate) };
}

export interface Session {
  metadata: { title: string; artist: string; album: string } | null;
  playbackState: string;
}

export function readMedia(players: Iterable<Player>, session: Session | undefined, now: number): Page["media"] {
  const player = mainPlayer(players);
  // Some players use an element that is not part of the page. Then the page has to say it plays.
  if (!player && session?.playbackState !== "playing") return undefined;
  const { title, artist, album } = session?.metadata ?? {};
  return {
    ...(title && { track: title }),
    ...(artist && { artist }),
    ...(album && { album }),
    ...(player && { playback: playbackOf(player, now) }),
  };
}
