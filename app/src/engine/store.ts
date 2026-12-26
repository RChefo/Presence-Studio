import type { Everything } from "@bindings/Everything";
import type { Library } from "@bindings/Library";
import type { Settings } from "@bindings/Settings";
import { useSyncExternalStore } from "react";
import { setLocale, t } from "@/i18n";
import { announce } from "@/lib/announce";
import { applySize, step } from "@/lib/size";
import { Client } from "./client";

export type Page = "studio" | "profiles" | "templates" | "automations" | "apps" | "settings";
const PAGES: Page[] = ["studio", "profiles", "templates", "automations", "apps", "settings"];

export interface Model extends Everything {
  status: "connecting" | "ready" | "failed" | "lost";
  page: Page;
  /** Part of the settings page. */
  section: string;
}

let model = { status: "connecting", page: "studio", section: "general" } as Model;
const listeners = new Set<() => void>();

export const get = () => model;
export function set(change: Partial<Model>) {
  model = { ...model, ...change };
  for (const l of listeners) l();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Read a part of the model. The selector has to return the same reference for the same model. */
export function useModel<T>(select: (m: Model) => T): T {
  return useSyncExternalStore(subscribe, () => select(model));
}

/** Wait until something is true, or for a while at most. */
export const settled = (test: () => boolean, ms: number) =>
  new Promise<void>((done) => {
    const check = () => {
      if (!test()) return;
      stop();
      clearTimeout(timer);
      done();
    };
    const stop = subscribe(check);
    const timer = setTimeout(() => (stop(), done()), ms);
    check();
  });

export function go(page: string | null, section?: string) {
  if (!page) return;
  // From the tray: show the page and do what the menu item says.
  if (page === "check-updates") {
    set({ page: "settings", section: "updates" });
    return void import("@/updates/state").then((u) => u.check());
  }
  if (PAGES.includes(page as Page)) set({ page: page as Page, ...(section && { section }) });
  else set({ page: "settings", section: page });
}

export const client = new Client({
  onEvent(e) {
    if (e.event === "state") set({ state: e.data });
    else if (e.event === "library") set({ library: e.data });
    else if (e.event === "open") {
      go(e.page);
      void import("@/lib/window").then((w) => w.raise());
    } else if (e.event === "quit") {
      leaving = true;
      void import("@/lib/window").then((w) => w.quit());
    }
  },
  onLost: () => void comeBack(),
});
export const call = client.call.bind(client);

export function applyAppearance(s: Settings) {
  const root = document.documentElement;
  const dark =
    s.appearance.theme === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
      : s.appearance.theme === "dark";
  root.dataset.theme = dark ? "dark" : "light";
  root.dataset.accent = s.appearance.accent;
  applySize(s.appearance.textSize ?? 100);
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (model.settings) applyAppearance(model.settings);
});

export async function start() {
  set({ status: "connecting" });
  try {
    const page = await client.connect();
    const all = await call("load");
    setLocale(all.settings.appearance.language);
    applyAppearance(all.settings);
    set({ ...all, status: "ready" });
    go(page);
  } catch (error) {
    console.error(error);
    set({ status: "failed" });
  }
}

let lostAt = -Infinity;
/** The user quits, so an engine that ends is no surprise. */
let leaving = false;

/** The engine is gone. Start it again without a word, and only say so if that does not help. */
async function comeBack() {
  if (leaving || model.status !== "ready") return;
  const again = performance.now() - lostAt < 10_000;
  lostAt = performance.now();
  try {
    if (again) throw new Error("lost twice in a short time");
    await client.connect();
    const all = await call("load");
    applyAppearance(all.settings);
    set(all);
  } catch (error) {
    console.error(error);
    set({ status: "lost" });
  }
}

/** Change the library here at once. The engine's answer or event replaces it later. */
export function editLibrary(change: Partial<Library>) {
  set({ library: { ...model.library, ...change } });
}

/** Change settings here at once and store them. Goes back if the engine refuses. */
export async function changeSettings(change: Partial<Settings>) {
  const before = model.settings;
  const settings = { ...before, ...change };
  set({ settings });
  applyAppearance(settings);
  try {
    set({ settings: await call("setSettings", { settings }) });
  } catch (error) {
    set({ settings: before });
    applyAppearance(before);
    throw error;
  }
}

/** One step larger or smaller, or back to normal. */
export async function changeTextSize(by: 1 | -1 | 0) {
  const { appearance } = model.settings;
  const textSize = by ? step(appearance.textSize, by) : 100;
  if (textSize !== appearance.textSize) await changeSettings({ appearance: { ...appearance, textSize } });
  announce(t.settings.general.textSizeNow(t.common.percent(textSize)));
}

// Lets tests and screenshots reach the running store. Not part of a build.
if (import.meta.env.DEV) Object.assign(window, { studio: { get, set, call, go } });
