import type { Activity } from "@bindings/Activity";
import type { Profile } from "@bindings/Profile";
import { useSyncExternalStore } from "react";
import { t } from "@/i18n";
import { isFull } from "@/lib/errors";
import { fail } from "@/ui/toast";
import { call, editLibrary, get, set, useModel } from "./store";

/**
 * Unsaved edits, one history per profile. The engine keeps the newest version of each draft, so
 * closing the window loses nothing.
 */
interface History {
  past: Activity[];
  now: Activity;
  future: Activity[];
  /** Field and time of the last edit. Typing in one field is one step. */
  last?: { field: string; at: number };
}

const MERGE_MS = 1200;
const STEPS = 200;
const SEND_MS = 300;

const drafts = new Map<string, History>();
const listeners = new Set<() => void>();
let editing: string | null = null;
let version = 0;
let timer: number | undefined;
let unsent: string | null = null;

const same = (a: Activity, b: Activity) => JSON.stringify(a) === JSON.stringify(b);
const saved = (id: string) => get().library.profiles.find((p) => p.id === id);

function changed() {
  version++;
  for (const l of listeners) l();
}

/** Tell the engine now, for example before the window closes. */
export function flushDraft() {
  clearTimeout(timer);
  const id = unsent;
  unsent = null;
  const profile = id && saved(id);
  if (!id || !profile) return;
  const now = drafts.get(id)?.now;
  const activity = now && !same(now, profile.activity) ? now : null;
  const others = Object.fromEntries(Object.entries(get().library.drafts).filter(([key]) => key !== id));
  editLibrary({ drafts: activity ? { ...others, [id]: activity } : others });
  // The text stays in this window either way. Only a lack of room does not pass by itself.
  void call("setDraft", { id, activity }).catch((error) => isFull(error) && fail(error, t.studio.draftNotKept));
}

function later(id: string) {
  if (unsent && unsent !== id) flushDraft();
  unsent = id;
  clearTimeout(timer);
  timer = window.setTimeout(flushDraft, SEND_MS);
}

function history(id: string): History | undefined {
  const profile = saved(id);
  if (!profile) return;
  let h = drafts.get(id);
  if (!h) {
    const kept = get().library.drafts[id];
    h = { past: kept ? [profile.activity] : [], now: kept ?? profile.activity, future: [] };
    drafts.set(id, h);
  }
  return h;
}

/** The profile in the editor: the one picked, or else the live one, or else the first. */
export function editingId(): string | null {
  const { library, state } = get();
  const known = (id: string | null) => (id && library.profiles.some((p) => p.id === id) ? id : null);
  editing = known(editing) ?? known(state.profile) ?? recent(library.profiles)?.id ?? null;
  return editing;
}
const recent = (list: Profile[]) =>
  list.reduce<Profile | undefined>((best, p) => (best && best.usedMs >= p.usedMs ? best : p), undefined);

export function edit(id: string, open = true) {
  editing = id;
  changed();
  if (open) set({ page: "studio" });
}

export function change(id: string, field: string, patch: Partial<Activity>) {
  const h = history(id);
  if (!h) return;
  const next = { ...h.now, ...patch };
  if (same(next, h.now)) return;
  const at = Date.now();
  const merge = h.last?.field === field && at - h.last.at < MERGE_MS && h.past.length > 0;
  drafts.set(id, {
    past: merge ? h.past : [...h.past, h.now].slice(-STEPS),
    now: next,
    future: [],
    last: { field, at },
  });
  later(id);
  changed();
}

export function undo(id: string) {
  const h = history(id);
  const now = h?.past.at(-1);
  if (!h || !now) return;
  drafts.set(id, { past: h.past.slice(0, -1), now, future: [h.now, ...h.future] });
  later(id);
  changed();
}

export function redo(id: string) {
  const h = history(id);
  const [now, ...future] = h?.future ?? [];
  if (!h || !now) return;
  drafts.set(id, { past: [...h.past, h.now], now, future });
  later(id);
  changed();
}

/** Go back to the saved version. This can be undone. */
export function discard(id: string) {
  const profile = saved(id);
  if (profile) change(id, "*discard", profile.activity);
}

/** The version in the editor. */
export const activityOf = (id: string) => history(id)?.now;

export async function save(id: string) {
  const profile = saved(id);
  const h = history(id);
  if (!profile || !h) return;
  clearTimeout(timer);
  unsent = null;
  const stored = await call("saveProfile", { profile: { ...profile, activity: h.now } });
  putProfile(stored);
  changed();
}

/** Use another address for a picture, in every profile and draft and in what can be undone. */
export async function replacePicture(from: string[], to: string) {
  const old = (src: string) => src !== to && from.includes(src);
  const swap = (a: Activity): Activity =>
    old(a.large.src) || old(a.small.src)
      ? { ...a, large: { ...a.large, src: old(a.large.src) ? to : a.large.src }, small: { ...a.small, src: old(a.small.src) ? to : a.small.src } }
      : a;
  flushDraft();
  for (const [id, h] of drafts) drafts.set(id, { ...h, past: h.past.map(swap), now: swap(h.now), future: h.future.map(swap) });
  changed();
  for (const profile of get().library.profiles) {
    const kept = get().library.drafts[profile.id];
    const activity = swap(profile.activity);
    // Saving a profile ends its draft.
    if (activity !== profile.activity) putProfile(await call("saveProfile", { profile: { ...profile, activity } }));
    if (!kept || (activity === profile.activity && swap(kept) === kept)) continue;
    const draft = swap(kept);
    await call("setDraft", { id: profile.id, activity: draft });
    editLibrary({ drafts: { ...get().library.drafts, [profile.id]: draft } });
  }
  changed();
}

/** Put a stored profile into the library here. */
export function putProfile(profile: Profile) {
  const { library } = get();
  const known = library.profiles.some((p) => p.id === profile.id);
  const { [profile.id]: _, ...others } = library.drafts;
  editLibrary({
    profiles: known ? library.profiles.map((p) => (p.id === profile.id ? profile : p)) : [...library.profiles, profile],
    drafts: others,
  });
}

export interface Draft {
  profile: Profile;
  activity: Activity;
  dirty: boolean;
  /** Names of the changed parts. */
  parts: string[];
  canUndo: boolean;
  canRedo: boolean;
}

const PARTS: Record<string, (keyof Activity)[]> = {
  kind: ["kind"],
  name: ["name"],
  details: ["details"],
  state: ["state"],
  large: ["large"],
  small: ["small"],
  timer: ["timer"],
  buttons: ["buttons"],
  party: ["party"],
  display: ["display"],
  links: ["detailsUrl", "stateUrl"],
  app: ["appId"],
};

let cache: { version: number; library: unknown; id: string | null; draft: Draft | null } | undefined;
function current(): Draft | null {
  const id = editingId();
  const { library } = get();
  if (cache && cache.version === version && cache.library === library && cache.id === id) return cache.draft;
  const profile = id ? saved(id) : undefined;
  const h = id ? history(id) : undefined;
  let draft: Draft | null = null;
  if (profile && h) {
    const differs = (k: keyof Activity) => JSON.stringify(h.now[k]) !== JSON.stringify(profile.activity[k]);
    const parts = Object.keys(PARTS).filter((part) => PARTS[part]?.some(differs));
    draft = {
      profile,
      activity: h.now,
      dirty: parts.length > 0,
      parts,
      canUndo: h.past.length > 0,
      canRedo: h.future.length > 0,
    };
  }
  cache = { version, library, id, draft };
  return draft;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
export function useDraft() {
  useModel((m) => m.library);
  return useSyncExternalStore(subscribe, current);
}
export const currentDraft = current;

export function isDirty(id: string) {
  const profile = saved(id);
  const h = drafts.get(id);
  return !!profile && !!h && !same(h.now, profile.activity);
}

export function resetDraft(id: string) {
  drafts.delete(id);
  if (unsent === id) unsent = null;
  changed();
}

/** Forget histories, for example after an import or when everything was deleted. */
export function resetDrafts() {
  drafts.clear();
  editing = null;
  unsent = null;
  changed();
}

// For the tests and for looking at pages while working on them.
if (import.meta.env.DEV) Object.assign((window as unknown as { studio: object }).studio, { edit });
