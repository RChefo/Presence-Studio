import type { Everything } from "@bindings/Everything";
import { t } from "@/i18n";
import { timeOfDay } from "./time";

/** Why this is shown, or why nothing is. */
export function reasonText({ state, library, settings, knownApps }: Pick<Everything, "state" | "library" | "settings" | "knownApps">) {
  const r = t.reason;
  switch (state.reason.type) {
    case "privacy":
      return state.privateUntilMs ? r.privacyUntil(timeOfDay(state.privateUntilMs)) : r.privacy;
    case "paused":
      return state.pausedUntilMs ? r.pausedUntil(timeOfDay(state.pausedUntilMs)) : r.paused;
    case "manual":
      return state.holdUntilMs ? t.studio.holdUntil(timeOfDay(state.holdUntilMs)) : r.manual;
    case "rule": {
      const { id } = state.reason;
      return r.rule(library.rules.find((x) => x.id === id)?.name || t.automations.newRule);
    }
    case "app": {
      const { id } = state.reason;
      const name = library.apps.find((x) => x.id === id)?.name ?? knownApps.find((x) => x.id === id)?.name ?? id;
      return settings.detection.mode === "foreground" ? r.appFront(name) : r.app(name);
    }
    default:
      return r[state.reason.type];
  }
}
