/** Which page is reported, and with what. The engine checks all of it again. */

import { permitted } from "../../shared/report.ts";
import { isAllowed, isPrivate } from "./hosts.ts";
import type { Page, Playback, Policy, Report } from "./protocol.ts";

/** The engine ignores smaller moves, so they are not worth a message. */
const JITTER_MS = 2500;

export interface OpenPage extends Page {
  site: string;
  /** Order of the last message, to prefer what started playing last. */
  order: number;
}

export interface Situation {
  /** Pages of all tabs by tab ID. */
  pages: ReadonlyMap<number, OpenPage>;
  /** The tab in front, while the browser is in front. */
  front?: number;
  /** Sites switched on in this browser. */
  sites: readonly string[];
  policy: Policy;
  paused: boolean;
}

/** `undefined` while nothing at all may be sent. */
export function makeReport({ pages, front, sites, policy, paused }: Situation): Report | undefined {
  if (!policy.enabled) return undefined;
  const nothing: Report = { active: false, vars: {} };
  if (paused) return nothing;

  const allowed = (p: OpenPage | undefined) =>
    p && sites.includes(p.site) && isAllowed(p.site, policy) && !isPrivate(p.site) ? p : undefined;
  const playing = [...pages.values()].filter((p) => p.media && allowed(p)).sort((a, b) => b.order - a.order);
  // One report can name only one site, so the page in front goes before music in another tab.
  const page = allowed(front === undefined ? undefined : pages.get(front)) ?? playing[0];
  if (!page) return nothing;

  const { website, media } = page;
  const { playback, ...track } = media ?? {};
  const vars = permitted({ website, page: page.page, ...track }, new Set(policy.vars));
  return { active: true, site: page.site, vars, ...(playback && { playback }) };
}

const near = (a: number | undefined, b: number | undefined) =>
  a === b || (a !== undefined && b !== undefined && Math.abs(a - b) < JITTER_MS);

export const samePlayback = (a: Playback | undefined, b: Playback | undefined): boolean =>
  near(a?.startMs, b?.startMs) && near(a?.endMs, b?.endMs);

export function sameReport(a: Report, b: Report): boolean {
  const rest = ({ playback: _, ...others }: Report) => JSON.stringify(others);
  return rest(a) === rest(b) && samePlayback(a.playback, b.playback);
}
