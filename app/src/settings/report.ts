import type { Model } from "@/engine/store";
import { errorNames } from "@/lib/errors";
import { platform } from "@/lib/native";

const FIELDS = "name|details|details_url|state|state_url|type|status_display_type|timestamps|start|end|assets|large_image|large_text|large_url|small_image|small_text|small_url|party|id|size|buttons|label|url|instance|activity|args|pid|nonce";
const RULES =
  "is not allowed(?: to be empty)?|is required|must be an? (?:string|number|integer|boolean|object|array|valid uri)|does not match any of the allowed types|" +
  "(?:length )?must be (?:at most|at least|(?:less|larger|greater) than or equal to) \\d{1,6}(?: characters long)?|must contain (?:at least|at most|less than or equal to) \\d{1,3} items";

/**
 * What Discord did not accept. Its message can quote what the user wrote, so only names of fields
 * with one of its fixed phrases are taken from it.
 */
export function refusedParts(message: string) {
  const found = [...message.matchAll(new RegExp(`"(${FIELDS})" (${RULES})`, "g"))].map(([, field, rule]) => `${field} ${rule}`);
  return [...new Set(found)].slice(0, 5).join(", ") || "for another reason";
}

/**
 * A problem report that is safe to publish. It is put together from numbers, switches and fixed
 * words only. Texts the user wrote, names, files, apps, sites, identifiers and Discord accounts
 * are never read here, and of Discord's own messages only fixed phrases are kept.
 */
export function report({ state: s, library: l, settings }: Pick<Model, "state" | "library" | "settings">) {
  const on = (o: object) =>
    Object.entries(o)
      .filter(([, v]) => v === true)
      .map(([k]) => k)
      .join(", ") || "none";
  const count = (kind: string) => s.sources.filter((x) => x.kind === kind).length;
  const lines: [string, string | number | boolean][] = [
    ["Version", s.version],
    ["System", platform],
    ["Connection", s.connection.type],
    ["Reason", s.reason.type],
    ["Showing", !!s.rendered],
    ["Confirmed by Discord", s.confirmed],
    ["Refused by Discord", s.refused === null ? false : refusedParts(s.refused)],
    ["Unknown images", s.droppedImages.length],
    ["Paused, private", `${s.paused}, ${s.private}`],
    ["Own application ID", settings.appId !== ""],
    ["Built-in application", s.builtInApp],
    ["Profiles, rules, apps", `${l.profiles.length}, ${l.rules.length}, ${l.apps.length}`],
    ["Detection", `${settings.detection.enabled} (${settings.detection.mode})`],
    ["Integrations on", on(settings.integrations)],
    ["Extensions connected", `editor ${count("editor")}, browser ${count("browser")}`],
    ["Starts at login", s.startsAtLogin],
    ["System supports", on(s.capabilities)],
    ["Notices", s.notices.join(", ") || "none"],
    ["Last errors", errorNames().join(", ") || "none"],
  ];
  return `${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}\n`;
}
