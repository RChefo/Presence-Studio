import { useLayoutEffect, useRef } from "react";
import { canMove, move, settle } from "@/lib/motion";

let request: { id: string; selector: string } | undefined;

/** Remember the control, not its position. Reordering, scrolling or navigation can move it. */
export function prepareSignal(id: string) {
  const key = CSS.escape(id);
  const ticket = { id, selector: `[data-row="${key}"] .shelf-action, #go-live[data-profile="${key}"]` };
  request = canMove() ? ticket : undefined;
  return () => {
    if (request === ticket) request = undefined;
  };
}

function land(target: Element, source?: Element | null) {
  if (!canMove()) return;
  const end = target.getBoundingClientRect();
  if (!end.width) return;
  const from = source?.isConnected && source.getBoundingClientRect();
  if (!from || !from.width || from.bottom <= 0 || from.top >= innerHeight) {
    move(target, [
      { transform: "translateY(7px) scale(.7)", opacity: .5 },
      { transform: "scale(1.12)", offset: .7 },
      { transform: "none", opacity: 1 },
    ], 200);
    return;
  }
  const x = from.left + from.width / 2 - end.left - end.width / 2;
  const y = from.top + from.height / 2 - end.top - end.height / 2;
  const disc = document.createElement("div");
  disc.className = "cut-flight";
  disc.setAttribute("aria-hidden", "true");
  Object.assign(disc.style, {
    left: end.left + "px", top: end.top + "px", width: end.width + "px", height: end.height + "px",
  });
  document.body.append(disc);
  const flight = move(disc, [
    { transform: `translate(${x}px,${y}px) scale(.7)`, opacity: .25 },
    { transform: `translate(${x * .58}px,${y * .34}px) scale(1.16)`, opacity: 1, offset: .46 },
    { transform: "translate(0,0)", opacity: 1, offset: .86 },
    { transform: "scale(.9)", opacity: 0 },
  ], 310, "cubic-bezier(.28,0,.25,1)");
  const remove = () => disc.remove();
  if (flight) void flight.finished.then(remove, remove);
  else remove();
  move(target, [
    { opacity: .3 }, { opacity: .3, offset: .74 },
    { opacity: 1, transform: "scale(1.17)", offset: .91 }, { opacity: 1, transform: "none" },
  ], 320, "linear");
  return () => { flight?.cancel(); remove(); };
}

export function useSignal(id: string | null, live: boolean, connection: string, refused: boolean) {
  const signal = useRef<HTMLButtonElement>(null);
  const last = useRef({ id, live, connection });
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { id, live, connection };
    if (connection !== before.connection) settle(signal.current?.querySelector('[role="status"]'));
    if (refused && request?.id === id) request = undefined;
    if (!live || (before.live && id === before.id)) return;
    const source = request && request.id === id ? document.querySelector(request.selector) : null;
    request = undefined;
    const target = signal.current?.querySelector(":scope > svg");
    // A reconnect without a publish needs only the in-place connection change.
    if (target && (source || id !== before.id)) return land(target, source);
  }, [id, live, connection, refused]);
  return signal;
}

export function historyFeedback(action: "undo" | "redo") {
  const icon = document.querySelector(`[data-history="${action}"] svg`);
  const sign = (document.documentElement.dir === "rtl") !== (action === "undo") ? -1 : 1;
  move(icon, [{ transform: `rotate(${sign * 42}deg)`, opacity: .55 }, { transform: "none", opacity: 1 }], 160);
}
