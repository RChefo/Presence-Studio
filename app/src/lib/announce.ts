import { useSyncExternalStore } from "react";

/** One text for screen readers at a time. The element that holds it is always on the page. */
let text = "";
const listeners = new Set<() => void>();
function put(next: string) {
  text = next;
  for (const l of listeners) l();
}

/** Tell a screen reader what happened. For results that are only seen elsewhere on the screen. */
export function announce(message: string) {
  // The same text twice is only read again if it was gone in between.
  put("");
  setTimeout(() => put(message), 50);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useAnnouncement = () => useSyncExternalStore(subscribe, () => text);
