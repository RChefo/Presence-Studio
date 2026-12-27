import { useSyncExternalStore } from "react";
import { t } from "@/i18n";

/** Seconds as Discord writes them: `4:07`, `1:12:08`. */
export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
export const timeOfDay = (ms: number) => timeFormat.format(ms);

// Schedule minutes are wall-clock values. A fixed UTC day avoids timezone and DST shifts.
const scheduleFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
export const scheduleTime = (minutes: number) => scheduleFormat.format(minutes * 60_000);

/** Native time inputs require `HH:MM` regardless of the displayed hour cycle. */
export const minuteToText = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export function textToMinute(text: string) {
  const [h, m] = text.split(":").map(Number);
  return Number.isInteger(h) && Number.isInteger(m) ? (h as number) * 60 + (m as number) : null;
}

export const duration = (minutes: number) =>
  minutes % 60 === 0 && minutes > 0 ? t.common.hours(minutes / 60) : t.common.minutes(minutes);

/** Bit 0 is Monday. */
export function dayText(days: number) {
  const d = days & 127;
  if (d === 127 || d === 0) return t.automations.everyDay;
  if (d === 0b0011111) return t.automations.weekdays;
  if (d === 0b1100000) return t.automations.weekend;
  return t.automations.dayNames.filter((_, i) => d & (1 << i)).join(", ");
}

/*
 * One clock for every running timer. It ticks at the start of each second, only while something
 * shows a timer and the window is visible.
 */
const listeners = new Set<() => void>();
let timer: number | undefined;
let nowMs = Date.now();

function tick() {
  nowMs = Date.now();
  for (const l of listeners) l();
  schedule();
}
function schedule() {
  clearTimeout(timer);
  timer = undefined;
  if (listeners.size && !document.hidden) timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
}
document.addEventListener("visibilitychange", () => (document.hidden ? schedule() : tick()));

function subscribe(listener: () => void) {
  if (!listeners.size) nowMs = Date.now();
  listeners.add(listener);
  if (listeners.size === 1) schedule();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) schedule();
  };
}
export const useNow = () => useSyncExternalStore(subscribe, () => nowMs);
