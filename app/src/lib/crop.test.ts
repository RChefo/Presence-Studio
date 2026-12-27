import { expect, test } from "vitest";
import { MAX_ZOOM, WHOLE, area, drag, fit } from "./crop";

const wide = { width: 1600, height: 800 };

test("starts with the largest square in the middle, as Discord does", () => {
  expect(area(wide, WHOLE)).toEqual({ left: 400, top: 0, side: 800 });
});

test("never shows an empty edge", () => {
  for (const crop of [{ x: 0, y: 0, zoom: 1 }, { x: 1, y: 1, zoom: 3 }, { x: 0.5, y: -4, zoom: 0.2 }, { x: 9, y: 0.5, zoom: 99 }]) {
    const { left, top, side } = area(wide, fit(wide, crop));
    expect(left).toBeGreaterThanOrEqual(-1e-6);
    expect(top).toBeGreaterThanOrEqual(-1e-6);
    expect(left + side).toBeLessThanOrEqual(wide.width + 1e-6);
    expect(top + side).toBeLessThanOrEqual(wide.height + 1e-6);
  }
  expect(fit(wide, { ...WHOLE, zoom: 99 }).zoom).toBe(MAX_ZOOM);
});

test("the picture follows the pointer", () => {
  // Half of the square's side to the right: 400 of the 1600 pixels.
  expect(drag(wide, WHOLE, 0.5, 0).x).toBeCloseTo(0.25);
  expect(drag(wide, WHOLE, 0, 0.5).y).toBe(0.5);
});
