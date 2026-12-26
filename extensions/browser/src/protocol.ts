/** What the parts of the extension, the bridge and the engine say to each other. */

export const VARS = ["website", "page", "track", "artist", "album"] as const;
export type Var = (typeof VARS)[number];
export type Values = Partial<Record<Var, string>>;

export interface Playback {
  startMs: number;
  endMs?: number;
}

/** To the engine. See `docs/PROTOCOL.md`. */
export interface Report {
  active: boolean;
  site?: string;
  vars: Values;
  playback?: Playback;
}

/** From the engine: what the user allows in the application. */
export interface Policy {
  enabled: boolean;
  vars: string[];
  sites: string[];
  /** Exceptions below an entry of `sites`. The closest entry decides. */
  sitesOff: string[];
}

export type LinkState =
  /** Not needed: no site is switched on, or reporting is paused. */
  | "idle"
  | "connecting"
  /** The browser does not know the bridge, so the application is not installed. */
  | "missing"
  /** The bridge does not accept this extension. */
  | "forbidden"
  /** The bridge started and ended. */
  | "failed"
  | "offline"
  | "refused"
  | "connected";

/** What a page tells the background. It never contains its address. */
export interface Page {
  website: string;
  page?: string;
  /** Only while something plays. */
  media?: { track?: string; artist?: string; album?: string; playback?: Playback };
}

/** What the background tells the popup. */
export interface Status {
  link: LinkState;
  policy: Policy;
  paused: boolean;
  /** Sites the user switched on in this browser. */
  sites: string[];
  /** The last report, exactly as it was sent. */
  sent?: Report;
}

export type Command = { type: "pause"; on: boolean } | { type: "site"; site: string; on: boolean };

export const NO_POLICY: Policy = { enabled: false, vars: [], sites: [], sitesOff: [] };
