/** What the popup says, decided apart from how it is drawn. */

import { isAllowed, isPrivate } from "./hosts.ts";
import { VARS, type LinkState, type Status, type Var } from "./protocol.ts";

export interface View {
  tone: "good" | "off" | "bad";
  /** Message keys. */
  title: string;
  detail: string;
  site?: { name: string; on: boolean; disabled: boolean };
  note: string;
  noteTone?: "warn";
  /** Exactly what the last report contained. */
  sent: { label: "site" | "playback" | Var; value: string }[];
}

type Key = Exclude<LinkState, "idle"> | "disabled" | "paused";

const TONES: Record<Key, View["tone"]> = {
  connected: "good",
  connecting: "off",
  disabled: "off",
  offline: "off",
  paused: "off",
  missing: "bad",
  forbidden: "bad",
  failed: "bad",
  refused: "bad",
};

function keyOf({ link, policy, paused }: Status): Key {
  // The open popup always connects, so idle lasts only a moment.
  if (link === "idle") return paused ? "paused" : "connecting";
  if (link !== "connected") return link;
  if (!policy.enabled) return "disabled";
  return paused ? "paused" : "connected";
}

const time = (ms: number, locale: string) =>
  new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function viewOf(status: Status, site: string | undefined, locale = "en"): View {
  const { link, policy, sites, sent } = status;
  const key = keyOf(status);
  const view: View = {
    tone: TONES[key],
    title: `status_${key}`,
    detail: `status_${key}_why`,
    note: "site_none",
    sent: [],
  };

  if (site) {
    const [on, blocked] = [sites.includes(site), isPrivate(site)];
    view.site = { name: site, on: on && !blocked, disabled: blocked };
    view.note = blocked ? "site_private" : on ? "site_on" : "site_off";
    if (on && !blocked && link === "connected" && policy.enabled && !isAllowed(site, policy)) {
      [view.note, view.noteTone] = ["site_not_in_app", "warn"];
    }
  }

  if (sent) {
    if (sent.site) view.sent.push({ label: "site", value: sent.site });
    for (const name of VARS) if (sent.vars[name]) view.sent.push({ label: name, value: sent.vars[name] });
    const { startMs, endMs } = sent.playback ?? {};
    if (startMs) view.sent.push({ label: "playback", value: `${time(startMs, locale)}${endMs ? ` – ${time(endMs, locale)}` : ""}` });
  }
  return view;
}
