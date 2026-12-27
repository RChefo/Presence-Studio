import { useLayoutEffect, useRef } from "react";

const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;
const running = new Map<Element, Animation>();
let artwork: { id: string; box: DOMRect } | undefined;
const ease = "cubic-bezier(.2,.8,.2,1)";

export function canMove() {
  return !document.hidden && !root.hasAttribute("data-hidden") && root.dataset.motion !== "reduce"
    && !reduce.matches && typeof Element.prototype.animate === "function";
}

// WAAPI effects aren't controlled by CSS. The underlying DOM is always the final state.
function stopIfQuiet() {
  if (canMove()) return;
  for (const animation of running.values()) animation.cancel();
  running.clear();
  artwork = undefined;
}
new MutationObserver(stopIfQuiet).observe(root, { attributes: true, attributeFilter: ["data-motion", "data-hidden"] });
document.addEventListener("visibilitychange", stopIfQuiet);
reduce.addEventListener("change", stopIfQuiet);

/** Only one gesture per surface. Repeated keypresses replace the previous effect immediately. */
export function move(target: Element | null | undefined, frames: Keyframe[], duration: number, easing = ease) {
  if (!target || !canMove()) return;
  running.get(target)?.cancel();
  const animation = target.animate(frames, { duration, easing });
  running.set(target, animation);
  const release = () => {
    if (running.get(target) === animation) running.delete(target);
  };
  void animation.finished.then(release, release);
  return animation;
}

export function slide(el: Element | null, by: number, axis: "x" | "y" = "x") {
  if (!by || !el) return;
  const sign = Math.sign(by) * (axis === "x" && root.dir === "rtl" ? -1 : 1);
  move(el, [
    { transform: axis === "x" ? `translateX(${sign * 16}px)` : `translateY(${sign * 10}px)`, opacity: .55 },
    { transform: "none", opacity: 1 },
  ], 175);
}

export function useSlide(index: number, axis: "x" | "y" = "x") {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(index);
  useLayoutEffect(() => {
    slide(ref.current, index - last.current, axis);
    last.current = index;
  }, [index, axis]);
  return ref;
}

export function settle(el: Element | null | undefined) {
  move(el, [{ transform: "translateY(3px)", opacity: .55 }, { transform: "none", opacity: 1 }], 145);
}

/** Capture only the source rectangle before the async create. No DOM or activity snapshots. */
export function artOrigin(selector: string) {
  if (!canMove()) return;
  const box = document.querySelector(selector)?.getBoundingClientRect();
  if (box?.width && box.height && box.bottom > 0 && box.top < innerHeight) return box;
}

export function carryArt(id: string, box?: DOMRect) {
  artwork = box && canMove() ? { id, box } : undefined;
}

/** The paper grows from the chosen proof or row. The real Discord surface never changes scale. */
export function unfoldArt(id: string, stage: HTMLElement) {
  const source = artwork;
  artwork = undefined;
  if (!source || source.id !== id || !canMove()) return;
  const from = source.box;
  const to = stage.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const x = (from.left + from.width / 2 - to.left) / to.width * 100;
  const y = (from.top + from.height / 2 - to.top) / to.height * 100;
  // Use a uniform scale. A rectangular cut preserves circles even when the proof is square.
  const scale = Math.max(from.width / to.width, from.height / to.height);
  const dx = 50 * (1 - from.width / (to.width * scale));
  const dy = 50 * (1 - from.height / (to.height * scale));
  move(stage.querySelector(".cut-scene"), [
    { transform: `translate(${x - 50}%, ${y - 50}%) scale(${scale})`, clipPath: `inset(${dy}% ${dx}% round 15px)` },
    { transform: "none", clipPath: "inset(0% 0% round 0px)" },
  ], 275);
}
