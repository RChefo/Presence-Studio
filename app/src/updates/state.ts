import { Channel, invoke } from "@tauri-apps/api/core";
import { useEffect, useState, useSyncExternalStore } from "react";
import { call, changeSettings, get, useModel } from "@/engine/store";

/** How far looking for an update or installing one has come. One for the whole window. */
export type Step =
  | { type: "idle" | "checking" | "newest" | "checkFailed" | "installFailed" | "installing" }
  | { type: "downloading"; received: number; total: number | null };

const REMIND_AFTER_MS = 24 * 3_600_000;

let step: Step = { type: "idle" };
// In a normal browser there is nobody to ask.
let supported: boolean | null = "__TAURI_INTERNALS__" in globalThis ? null : false;
const listeners = new Set<() => void>();
const changed = () => {
  for (const l of listeners) l();
};
export function setStep(next: Step) {
  step = next;
  changed();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useStep = () => useSyncExternalStore(subscribe, () => step);

/** Whether this copy can update itself. `null` until that is known. */
export function useSupported() {
  useEffect(() => {
    if (supported === null)
      void invoke<boolean>("updates_supported").then(
        (yes) => ((supported = yes), changed()),
        () => ((supported = false), changed()),
      );
  }, []);
  return useSyncExternalStore(subscribe, () => supported);
}

export const isWorking = (s: Step) => s.type === "downloading" || s.type === "installing";

/** Look for a newer version now. What is found arrives in the engine's state. */
export async function check() {
  if (step.type === "checking" || isWorking(step)) return;
  setStep({ type: "checking" });
  try {
    const found = await invoke<boolean>("check_update");
    setStep({ type: found ? "idle" : "newest" });
  } catch (error) {
    console.error(error);
    setStep({ type: "checkFailed" });
  }
}

/** Download, verify and install. The window closes and the new version opens by itself. */
export async function install() {
  if (isWorking(step)) return;
  const progress = new Channel<Step>();
  progress.onmessage = setStep;
  setStep({ type: "downloading", received: 0, total: null });
  try {
    const done = await invoke<boolean>("install_update", { progress });
    if (!done) setStep({ type: "idle" });
  } catch (error) {
    console.error(error);
    setStep({ type: "installFailed" });
  }
}
/** Stop the download. Nothing was changed until then. */
export const cancel = () => void invoke("cancel_update").catch(console.error);

/** Do not mention this update again until tomorrow. Settings and the tray still show it. */
export const later = () => changeSettings({ updates: { ...get().settings.updates, remindMs: Date.now() + REMIND_AFTER_MS } });

/** The update to tell the user about on every page, or null after "Remind me later". */
export function useOffer() {
  const update = useModel((m) => m.state.update);
  const remindMs = useModel((m) => m.settings.updates.remindMs);
  const [, wake] = useState(0);
  const wait = remindMs - Date.now();
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => wake((n) => n + 1), Math.min(wait + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [remindMs, wait > 0]);
  // A clock that was wrong must not silence updates for years.
  return update && (wait <= 0 || wait > REMIND_AFTER_MS) ? update : null;
}
export const dismissFinished = () => call("dismissNotices");
