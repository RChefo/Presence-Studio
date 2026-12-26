type Find = () => Element | null | undefined;
type Place = string | Find;

function goTo(place: Place) {
  const el = typeof place === "string" ? document.querySelector(place) : place();
  if (!(el instanceof HTMLElement)) return false;
  el.focus();
  return document.activeElement === el;
}

/** Move the focus once React has drawn what it goes to. */
export const focusSoon = (place: Place) => void requestAnimationFrame(() => goTo(place));

/**
 * The control with the focus may just have been removed. If so, continue at the first of these
 * places that exists. Closing menus, dialogs and messages hand the focus back a little later, so
 * this looks for a second, and it never takes the focus away from anything else.
 */
export function keepFocus(...places: Place[]) {
  let frames = 0;
  const look = () => {
    const at = document.activeElement;
    const leaving = !!at?.closest("[data-closed], [data-ending-style]");
    if (at && at !== document.body && !leaving) return;
    if (!leaving && places.some(goTo)) return;
    if (frames++ < 60) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/** Where to continue when an entry of a list is gone: the next one, or else the one before. */
export const neighbour = (ids: string[], id: string) => {
  const at = ids.indexOf(id);
  return ids[at + 1] ?? ids[at - 1] ?? null;
};
/** The main control of an entry. Lists mark their entries with `data-row`. */
export const row = (id: string | null) => `[data-row="${CSS.escape(id ?? "")}"] [data-main]`;
export const heading = "main h1";
