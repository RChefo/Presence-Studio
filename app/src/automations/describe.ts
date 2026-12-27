import type { Condition } from "@bindings/Condition";
import type { Trigger } from "@bindings/Trigger";
import { get } from "@/engine/store";
import { t } from "@/i18n";
import { dayText, duration, scheduleTime } from "@/lib/time";

export function appName(id: string) {
  const { library, knownApps } = get();
  return library.apps.find((a) => a.id === id)?.name || knownApps.find((k) => k.id === id)?.name || id.replace(/^custom:/, "") || "…";
}

/** "every day" stands alone, everything else is "on" those days. */
const onDays = (days: number) => ((days & 127) === 127 ? dayText(days) : t.automations.on(dayText(days)));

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
      return s.timeBetween(onDays(c.days), scheduleTime(c.from), scheduleTime(c.to));
    case "atTime":
      return s.atTime(onDays(c.days), scheduleTime(c.minute));
    case "idleFor":
      return s.idleFor(duration(c.minutes));
    case "siteActive":
      return s.siteActive(c.site || "…");
    default:
      return s[c.type];
  }
}
export const needsDetection = (c: Condition | Trigger) => c.type.startsWith("app");
