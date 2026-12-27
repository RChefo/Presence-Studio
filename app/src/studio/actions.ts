import type { ManualHold } from "@bindings/ManualHold";
import type { Profile } from "@bindings/Profile";
import { EngineError } from "@/engine/client";
import { edit, flushDraft, isDirty, putProfile, resetDraft, save } from "@/engine/draft";
import { call, get, set, settled } from "@/engine/store";
import { t } from "@/i18n";
import { announce } from "@/lib/announce";
import { heading, keepFocus, neighbour, row } from "@/lib/focus";
import { attempt, fail, say, sayUndo } from "@/ui/toast";
import { settle } from "@/lib/motion";
import { prepareSignal } from "./feedback";
import { liveStatus } from "./live";
import { uploadDraft } from "./uploads";

const hide = (on: boolean) => call("setPrivate", { on, minutes: null });

/** What the main button does: upload new pictures, save, and show the profile or update it. */
export async function apply(id: string) {
  const { private: hidden } = get().state;
  if (!(await uploadDraft(id))) return;
  // An upload can outlast an automatic switch, or somebody who starts private mode meanwhile.
  const { state } = get();
  // Saving an active profile already updates Discord. That keeps its timer and hold.
  if (state.profile === id && state.rendered && !state.private && !state.paused) await saveDraft(id);
  else await goLive(id, null, hidden);
}

/**
 * Save the draft if there is one, then show the profile. Private mode hides it all the same, so
 * either that ends as well, or the user is told.
 */
export async function goLive(id: string, hold: ManualHold | null = null, leavePrivate = false) {
  const draft = () => !!get().library.drafts[id] || isDirty(id);
  if (draft() && !(await uploadDraft(id))) return;
  const cancel = prepareSignal(id);
  const ok = await attempt(async () => {
    if (draft()) await save(id);
    await call("activate", { id, hold });
    if (leavePrivate) await hide(false);
  }, t.studio.goLiveFailed);
  const name = get().library.profiles.find((p) => p.id === id)?.name;
  if (!ok || name === undefined) return cancel();
  if (get().state.private && !leavePrivate) {
    cancel();
    return say(t.studio.stillPrivate(name), { action: { label: t.studio.endPrivate, run: () => void attempt(() => hide(false)) } });
  }
  // Discord answers within a moment, if it is there at all.
  const status = () => (get().state.profile === id ? liveStatus(get().state) : null);
  await settled(() => ![null, "sending"].includes(status()), 3000);
  const result = status();
  if (result) announce(t.studio.outcome[result](name));
  // Discord takes only a few changes in a short time, so the last word may come later.
  if (result === "sending") void settled(() => status() !== "sending", 30_000).then(() => status() === "live" && announce(t.studio.outcome.live(name)));
}

export async function saveDraft(id: string) {
  if (!(await uploadDraft(id))) return false;
  const { state } = get();
  const updating = state.profile === id && state.rendered && !state.private && !state.paused;
  const cancel = updating ? prepareSignal(id) : undefined;
  const note = document.querySelector(".cut-note");
  const ok = await attempt(() => save(id), t.studio.saveFailed);
  if (!ok) cancel?.();
  else if (note?.isConnected) settle(note);
  return ok;
}

export async function createProfile(profile: Omit<Profile, "id" | "createdMs" | "updatedMs" | "usedMs">) {
  try {
    const stored = await call("saveProfile", { profile: { ...profile, id: "", createdMs: 0, updatedMs: 0, usedMs: 0 } });
    putProfile(stored);
    return stored;
  } catch (error) {
    fail(error, t.studio.saveFailed);
    return null;
  }
}

export async function duplicateProfile(p: Profile, open = true) {
  const copy = await createProfile({ ...p, name: t.common.copyOf(p.name), shortcut: "", favorite: false });
  if (copy && open) edit(copy.id);
}

export async function deleteProfile(p: Profile) {
  // The engine keeps the unsaved draft for an undo, so it needs the newest one.
  flushDraft();
  const ids = get().library.profiles.map((x) => x.id);
  const ok = await attempt(async () => {
    const library = await call("deleteProfile", { id: p.id });
    const { settings } = get();
    set({ library, settings: { ...settings, fallbackProfile: settings.fallbackProfile === p.id ? null : settings.fallbackProfile } });
  });
  if (!ok) return;
  resetDraft(p.id);
  keepFocus(row(neighbour(ids, p.id)), heading);
  sayUndo(t.profiles.deleted(p.name), () => void undeleteProfile(p.id));
}

/** The engine knows everything that was lost with the profile: its place, draft, rules and apps. */
async function undeleteProfile(id: string) {
  try {
    const { library, settings } = await call("undeleteProfile", { id });
    set({ library, settings });
    keepFocus(row(id), heading);
  } catch (error) {
    fail(error, t.profiles.undeleteFailed, error instanceof EngineError && error.code === "invalid" ? t.profiles.undeleteGone : undefined);
  }
}

export const changeProfile = (p: Profile, change: Partial<Profile>) =>
  attempt(async () => putProfileKeepingDraft(await call("saveProfile", { profile: { ...p, ...change } })), t.studio.saveFailed);

function putProfileKeepingDraft(p: Profile) {
  const draft = get().library.drafts[p.id];
  putProfile(p);
  if (draft) {
    const { library } = get();
    set({ library: { ...library, drafts: { ...library.drafts, [p.id]: draft } } });
    void call("setDraft", { id: p.id, activity: draft }).catch(() => {});
  }
}
