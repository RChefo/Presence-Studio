import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as { method: string; params: any }[]);
vi.mock("./client", () => ({
  Client: class {
    call = async (method: string, params: any) => {
      sent.push({ method, params });
      return method === "saveProfile" ? params.profile : null;
    };
  },
}));

import { EMPTY_ACTIVITY } from "@/profiles/new";
import { change, currentDraft, discard, edit, flushDraft, redo, resetDrafts, save, undo } from "./draft";
import { get, set } from "./store";

const profile = (id: string) => ({ id, name: id, activity: { ...EMPTY_ACTIVITY } });
const type = (field: "details" | "state", text: string) => change("a", field, { [field]: text });
const details = () => currentDraft()?.activity.details;

beforeEach(() => {
  vi.useFakeTimers();
  resetDrafts();
  sent.length = 0;
  set({ library: { profiles: [profile("a"), profile("b")], drafts: {}, rules: [], apps: [] } as never });
  edit("a");
});
afterEach(() => void vi.useRealTimers());

it("treats typing in one field as one step", () => {
  for (const s of ["H", "He", "Hel"]) type("details", s);
  type("state", "x");
  undo("a");
  expect(details()).toBe("Hel");
  undo("a");
  expect(details()).toBe("");
  redo("a");
  expect(details()).toBe("Hel");
});
it("starts a new step after a pause and forgets the future after an edit", () => {
  type("details", "one");
  vi.advanceTimersByTime(5000);
  type("details", "two");
  undo("a");
  expect(details()).toBe("one");
  type("details", "three");
  redo("a");
  expect(details()).toBe("three");
});
it("hands the newest draft to the engine once, and nothing when it equals the profile", () => {
  type("details", "x");
  type("details", "xy");
  vi.advanceTimersByTime(1000);
  expect(sent).toMatchObject([{ method: "setDraft", params: { id: "a", activity: { details: "xy" } } }]);
  expect(get().library.drafts.a?.details).toBe("xy");
  discard("a");
  flushDraft();
  expect(sent.at(-1)?.params).toMatchObject({ id: "a", activity: null });
});
it("saves the draft into the profile", async () => {
  type("details", "kept");
  await save("a");
  expect(get().library.profiles[0]?.activity.details).toBe("kept");
  expect(currentDraft()?.dirty).toBe(false);
});
