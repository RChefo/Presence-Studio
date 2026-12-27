import type { Activity } from "@bindings/Activity";
import type { Rendered } from "@bindings/Rendered";
import type { VarInfo } from "@bindings/VarInfo";
import { edit } from "@/engine/draft";
import { get } from "@/engine/store";
import { t } from "@/i18n";
import { announce } from "@/lib/announce";
import { splitLiveText } from "@/lib/live-text";
import { carryArt } from "@/lib/motion";
import { freeName } from "@/profiles/new";
import { createProfile } from "@/studio/actions";
import { holdTemplate } from "@/studio/preview";
import { TILES, type Template } from "./format";

export async function addTemplate(x: Template, open = true, origin?: DOMRect) {
  const p = await createProfile({
    name: freeName(x.name),
    icon: x.icon,
    color: TILES[x.category],
    category: "",
    favorite: false,
    shortcut: "",
    subject: x.subject,
    activity: x.activity,
  });
  if (p && open) {
    const { variables, settings } = get();
    holdTemplate(p.id, example(x, variables, settings.appId));
    carryArt(p.id, origin);
    edit(p.id);
    announce(t.templates.added(p.name));
  }
  return p;
}

/** The template with example values, so that the gallery shows what it is for. */
export function example({ activity: a, subject, name }: Template, variables: VarInfo[], appId: string): Rendered {
  const values = new Map(variables.map((v) => [v.name as string, v.example]));
  if (subject) values.set("activity", subject);
  values.set("profile", name);
  // One example app cannot suit every template. The words a template falls back to do.
  const fill = (s: string) => splitLiveText(s).map((part) => {
    if (typeof part === "string") return part;
    return (part.name === "application" && part.fallback) || values.get(part.name) || part.fallback || "";
  }).join("").trim() || null;
  const image = (i: Activity["large"]) => (i.src ? { src: i.src, text: fill(i.text), url: i.url || null } : null);
  const now = Date.now();
  const [startMs, endMs] =
    a.timer.type === "playback"
      ? [now - 94_000, now + 154_000]
      : a.timer.type === "countdown"
        ? [null, now + a.timer.minutes * 60_000]
        : a.timer.type === "until"
          ? [null, now + 42 * 60_000]
          : a.timer.type === "none"
            ? [null, null]
            : [now - 754_000, null];
  return {
    appId, kind: a.kind, name: fill(a.name), details: fill(a.details), detailsUrl: null, state: fill(a.state), stateUrl: null,
    display: a.display, large: image(a.large), small: image(a.small), buttons: a.buttons, startMs, endMs, party: a.party,
  };
}
