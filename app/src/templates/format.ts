import type { Activity } from "@bindings/Activity";
import type { Source } from "@bindings/Source";
import { artUrl, drawings } from "@/art";
import { t } from "@/i18n";
import { isLocal } from "@/lib/pictures";
import { EMPTY_ACTIVITY } from "@/profiles/new";

/**
 * A template is a JSON file with plain values. `docs/TEMPLATES.md` describes the format and
 * `templates/` holds the ones that ship with the app. Everything here comes from strangers, so each
 * value is checked, unknown keys are refused, and nothing in a file is ever run.
 */
export interface Template {
  id: string;
  name: string;
  description: string;
  author: string;
  category: Category;
  tags: string[];
  icon: string;
  needs: Exclude<Source, "builtin">[];
  subject: string;
  activity: Activity;
}
export const CATEGORIES = ["programming", "gaming", "studying", "productivity", "music", "entertainment", "design", "streaming", "personal"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Tile behind the symbol of a template that has no drawing. */
export const TILES: Record<Category, string> = { programming: "teal", gaming: "sand", studying: "forest", productivity: "navy", music: "brick", entertainment: "plum", design: "rose", streaming: "sky", personal: "teal" };

export const TEMPLATE_FORMAT = 1;
const NEEDS = ["detection", "editor", "browser", "media"] as const;
const KINDS = ["playing", "listening", "watching", "competing"] as const;
const DISPLAYS = ["name", "details", "state"] as const;

class Refused extends Error {}
const refuse = (where: string, what: string): never => {
  throw new Refused(where === "template" && what === wrong().object ? t.templates.notTemplate : t.templates.refusedAt(where, what));
};
const wrong = () => t.templates.problem;
type Json = Record<string, unknown>;

function object(where: string, v: unknown, keys: string[]): Json {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return refuse(where, wrong().object);
  const extra = Object.keys(v).find((k) => !keys.includes(k));
  if (extra !== undefined) refuse(where, wrong().unknownKey(extra.slice(0, 40)));
  return v as Json;
}
function text(where: string, v: unknown, max: number, needed = false): string {
  if (v === undefined && !needed) return "";
  if (typeof v !== "string") return refuse(where, wrong().text);
  if (v.length > max) refuse(where, wrong().tooLong(max));
  if (needed && !v.trim()) refuse(where, wrong().empty);
  // Control characters and invisible direction marks could disguise a text.
  if (/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)) refuse(where, wrong().invisible);
  return v;
}
function oneOf<T extends string>(where: string, v: unknown, all: readonly T[], otherwise?: T): T {
  if (v === undefined && otherwise !== undefined) return otherwise;
  return all.includes(v as T) ? (v as T) : refuse(where, wrong().oneOf(all.join(", ")));
}
function whole(where: string, v: unknown, min: number, max: number): number {
  return Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : refuse(where, wrong().whole(min, max));
}
function list(where: string, v: unknown, max: number): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return refuse(where, wrong().list);
  if (v.length > max) refuse(where, wrong().tooMany(max));
  return v;
}
function link(where: string, v: unknown, max: number, needed = false): string {
  const url = text(where, v, max, needed);
  if (!url) return "";
  if (!URL.canParse(url) || new URL(url).protocol !== "https:") refuse(where, wrong().https);
  return url;
}
function image(where: string, v: unknown) {
  if (v === undefined) return EMPTY_ACTIVITY.large;
  const o = object(where, v, ["src", "text", "url"]);
  let src = text(`${where}.src`, o.src, 300);
  if (src.startsWith("art:")) {
    const name = src.slice(4);
    if (!(drawings as string[]).includes(name)) refuse(`${where}.src`, wrong().artwork);
    src = artUrl(name);
  } else if (src.includes(":")) src = link(`${where}.src`, src, 300);
  return { src, text: text(`${where}.text`, o.text, 128), url: link(`${where}.url`, o.url, 256) };
}
function timer(v: unknown): Activity["timer"] {
  if (v === undefined) return { type: "none" };
  const o = object("timer", v, ["type", "minutes", "minute"]);
  const type = oneOf("timer.type", o.type, ["none", "elapsed", "clock", "countdown", "until", "playback"] as const);
  if (type === "countdown") return { type, minutes: whole("timer.minutes", o.minutes, 1, 7 * 24 * 60) };
  if (type === "until") return { type, minute: whole("timer.minute", o.minute, 0, 1439) };
  return { type };
}
function activity(v: unknown): Activity {
  const o = object("activity", v, ["kind", "name", "details", "detailsUrl", "state", "stateUrl", "display", "large", "small", "buttons", "timer", "party"]);
  const party = o.party === undefined ? null : object("party", o.party, ["size", "max"]);
  return {
    // A template can never choose the Discord application.
    appId: "",
    kind: oneOf("kind", o.kind, KINDS, "playing"),
    name: text("name", o.name, 128),
    details: text("details", o.details, 128),
    detailsUrl: link("detailsUrl", o.detailsUrl, 256),
    state: text("state", o.state, 128),
    stateUrl: link("stateUrl", o.stateUrl, 256),
    display: oneOf("display", o.display, DISPLAYS, "name"),
    large: image("large", o.large),
    small: image("small", o.small),
    buttons: list("buttons", o.buttons, 2).map((b, i) => {
      const at = `buttons.${i}`;
      const x = object(at, b, ["label", "url"]);
      return { label: text(`${at}.label`, x.label, 32, true), url: link(`${at}.url`, x.url, 512, true) };
    }),
    timer: timer(o.timer),
    party: party && { size: whole("party.size", party.size, 1, 9999), max: whole("party.max", party.max, 1, 9999) },
  };
}

export type Read = { ok: true; template: Template } | { ok: false; problem: string };

export function readTemplate(v: unknown): Read {
  try {
    const o = object("template", v, ["$schema", "format", "id", "name", "description", "author", "category", "tags", "icon", "needs", "subject", "activity"]);
    if (o.format !== TEMPLATE_FORMAT) refuse("format", wrong().format(TEMPLATE_FORMAT));
    const id = text("id", o.id, 48, true);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) refuse("id", wrong().id);
    return {
      ok: true,
      template: {
        id,
        name: text("name", o.name, 48, true),
        description: text("description", o.description, 160),
        author: text("author", o.author, 48),
        category: oneOf("category", o.category, CATEGORIES),
        tags: list("tags", o.tags, 12).map((x) => text("tags", x, 24, true)),
        icon: text("icon", o.icon, 24) || "custom",
        needs: list("needs", o.needs, 4).map((x) => oneOf("needs", x, NEEDS)),
        subject: text("subject", o.subject, 64),
        activity: activity(o.activity),
      },
    };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, problem: e.message };
    throw e;
  }
}

/** A profile as a template file. Personal parts such as the application and shortcut stay out. */
export function writeTemplate(name: string, icon: string, subject: string, a: Activity): Record<string, unknown> {
  const keep = <T,>(v: T, empty: T) => (JSON.stringify(v) === JSON.stringify(empty) ? undefined : v);
  const pic = (i: Activity["large"]) => {
    // A picture that is only on this computer would mean nothing to anybody else.
    const src = isLocal(i.src) ? "" : i.src;
    if (!src && !i.text && !i.url) return undefined;
    const known = drawings.find((d) => artUrl(d) === src);
    return { src: known ? `art:${known}` : src, text: i.text || undefined, url: i.url || undefined };
  };
  const { appId: _, large, small, timer, ...rest } = a;
  const empty = EMPTY_ACTIVITY as unknown as Json;
  return {
    format: TEMPLATE_FORMAT,
    id: name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "template",
    name: name.slice(0, 48),
    description: "",
    author: "",
    category: "personal",
    icon,
    subject: subject || undefined,
    activity: {
      ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, keep(v, empty[k] as typeof v)])),
      party: a.party ?? undefined,
      large: pic(large),
      small: pic(small),
      timer: timer.type === "custom" ? { type: "elapsed" } : timer.type === "none" ? undefined : timer,
    },
  };
}
