import type { State } from "@bindings/State";
import type { ManualHold } from "@bindings/ManualHold";
import type { Model } from "@/engine/store";
import { t } from "@/i18n";
import { duration } from "@/lib/time";

export type LiveStatus = "live" | "sending" | "waiting" | "notConnected" | "refused";

/** What really happens to the chosen profile. Only `live` means that others can see it. */
export function liveStatus({ rendered, connection, refused, confirmed }: Pick<State, "rendered" | "connection" | "refused" | "confirmed">): LiveStatus | null {
  if (!rendered) return null;
  switch (connection.type) {
    case "connected":
      return refused !== null ? "refused" : confirmed ? "live" : "sending";
    // These end without the user changing anything here.
    case "searching":
    case "connecting":
    case "signedOut":
      return "waiting";
    default:
      return "notConnected";
  }
}

/** Something other than the user could change what is shown. */
export const automatic = ({ library, settings }: Pick<Model, "library" | "settings">) =>
  library.rules.some((r) => r.enabled) || (settings.detection.enabled && library.apps.some((a) => a.profile));

const HOLDS: ManualHold[] = [
  { type: "untilChange" },
  { type: "minutes", minutes: 30 },
  { type: "minutes", minutes: 60 },
  { type: "minutes", minutes: 240 },
  { type: "untilResumed" },
];
/** How long a pick can stay. Without automations, two of them would mean the same. */
export const holds = (auto: boolean) => HOLDS.filter((h) => auto || h.type !== "untilResumed");
export const holdText = (h: ManualHold, auto = true) =>
  h.type === "minutes" ? t.studio.stayFor(duration(h.minutes)) : h.type === "untilResumed" ? t.studio.stayUntilResumed : auto ? t.studio.stayUntilChange : t.studio.stayUntilPick;
