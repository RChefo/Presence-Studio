/**
 * The text size, and how much room is left with it. The size is the CSS `zoom` of the page and of
 * each overlay. Media queries do not notice it, so the layout asks these attributes instead.
 */
export const SIZES = [80, 90, 100, 110, 125, 150, 175, 200];

const root = document.documentElement;
let factor = 1;

/** Lengths from the pointer and from `getBoundingClientRect` are this much larger than in CSS. */
export const zoom = () => factor;

/** Narrow: less than three columns. Tight: one column. Short and low: smaller screens in the studio.
 *  Flow: not even that fits, so whole pages scroll instead of parts of them. */
export function room(width: number, height: number) {
  const tight = width < 760;
  return { narrow: width < 1000, tight, short: height <= 680, low: height < 600, flow: tight || height < 440 };
}

function measure() {
  for (const [name, on] of Object.entries(room(innerWidth / factor, innerHeight / factor))) root.toggleAttribute(`data-${name}`, on);
}
addEventListener("resize", measure);
measure();

export function applySize(percent: number) {
  factor = percent / 100;
  root.style.setProperty("--zoom", String(factor));
  measure();
}

/** The next size in a direction. A value between two steps goes to the nearer one on that side. */
export const step = (percent: number, by: 1 | -1) =>
  (by > 0 ? SIZES.find((s) => s > percent) : SIZES.findLast((s) => s < percent)) ?? percent;
