import { describe, expect, it } from "vitest";
import { SIZES, room, step } from "@/lib/size";
import { placeOf } from "./reorder";
import { shortcutFrom } from "./shortcut-input";

describe("shortcuts", () => {
  const press = (code: string, mods = "", key = "x") =>
    shortcutFrom({ code, key, ctrlKey: mods.includes("c"), altKey: mods.includes("a"), shiftKey: mods.includes("s"), metaKey: mods.includes("m") });
  it("takes keys that no other program needs", () => {
    expect(press("Digit1", "ca")).toEqual({ keys: "Ctrl+Alt+1" });
    expect(press("KeyK", "cs")).toEqual({ keys: "Ctrl+Shift+K" });
    expect(press("F5", "c")).toEqual({ keys: "Ctrl+F5" });
    for (const f of ["F13", "F19", "F24"]) expect(press(f)).toEqual({ keys: f });
  });
  it("refuses keys that would be taken from every program", () => {
    for (const code of ["KeyA", "F1", "F12", "Space", "Digit3", "ArrowUp"]) expect(press(code), code).toEqual({ refused: "bare" });
    expect(press("KeyA", "s")).toEqual({ refused: "bare" });
    expect(press("KeyC", "c")).toEqual({ refused: "weak" });
    expect(press("Backquote", "ca")).toEqual({ refused: "unknown" });
  });
  it("waits while only modifiers are held", () => expect(press("ControlLeft", "c", "Control")).toBeNull());
});

describe("dragging rows of different height", () => {
  const rows = [{ top: 0, height: 40 }, { top: 43, height: 120 }, { top: 166, height: 40 }];
  it("passes a row when the middles pass", () => {
    expect(placeOf(rows, 0, 80)).toBe(0);
    expect(placeOf(rows, 0, 85)).toBe(1);
    expect(placeOf(rows, 0, 170)).toBe(2);
    expect(placeOf(rows, 2, -80)).toBe(2);
    expect(placeOf(rows, 2, -85)).toBe(1);
    expect(placeOf(rows, 1, 0)).toBe(1);
  });
});

describe("text size", () => {
  it("steps through the sizes and stops at both ends", () => {
    expect([step(100, 1), step(100, -1), step(200, 1), step(80, -1), step(130, 1), step(130, -1)]).toEqual([110, 90, 200, 80, 150, 125]);
    expect(SIZES).toContain(100);
  });
  it("goes to one column when large text leaves little room", () => {
    expect(room(1080, 720)).toMatchObject({ narrow: false, tight: false, flow: false });
    expect(room(760, 520)).toMatchObject({ narrow: true, tight: false, low: true, flow: false });
    expect(room(540, 360)).toMatchObject({ tight: true, flow: true });
  });
});
