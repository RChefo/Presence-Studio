import type { Condition } from "@bindings/Condition";
import type { Trigger } from "@bindings/Trigger";
import { get } from "@/engine/store";
import { t } from "@/i18n";
import { dayText, duration, minuteToText } from "@/lib/time";

export function appName(id: string) {
  const { library, knownApps } = get();
  return library.apps.find((a) => a.id === id)?.name || knownApps.find((k) => k.id === id)?.name || id.replace(/^custom:/, "") || "…";
}

/** A condition or trigger in words. */
export function describe(c: Condition | Trigger): string {
  const s = t.automations.sentence;
  switch (c.type) {
    case "appActive":
    case "appRunning":
    case "appOpened":
    case "appClosed":
      return s[c.type](appName(c.app));
    case "timeBetween":
      return s.timeBetween(dayText(c.days), minuteToText(c.from), minuteToText(c.to));
    case "atTime":
      return s.atTime(dayText(c.days), minuteToText(c.minute));
    case "idleFor":
      return s.idleFor(duration(c.minutes));
    case "siteActive":
      return s.siteActive(c.site || "…");
    default:
      return s[c.type];
  }
}
export const needsDetection = (c: Condition | Trigger) => c.type.startsWith("app");
