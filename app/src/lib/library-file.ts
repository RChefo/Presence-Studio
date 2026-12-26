import type { Library } from "@bindings/Library";
import type { Profile } from "@bindings/Profile";

/** Exported files say what they are, so that another program's JSON is not taken for one. */
const FORMAT = "presence-studio";
const VERSION = 1;

export const EMPTY_LIBRARY: Library = { version: 1, profiles: [], rules: [], apps: [], drafts: {}, favoriteTemplates: [] };

/** Shortcuts are part of a whole library. In a file with some profiles they would only get in the way. */
export function writeFile(library: Partial<Library>, { shortcuts = false } = {}) {
  const profiles = (library.profiles ?? []).map((p) => ({ ...p, usedMs: 0, shortcut: shortcuts ? p.shortcut : "" }));
  return `${JSON.stringify({ format: FORMAT, version: VERSION, library: { ...EMPTY_LIBRARY, ...library, profiles, drafts: {} } }, null, 2)}\n`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Read an exported file. Only its outline is checked here. The engine reads every value itself and
 * fills in what is missing, so a file cannot bring in anything it does not know.
 */
export function readFile(text: string): Library | null {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(file) || file.format !== FORMAT || !isObject(file.library)) return null;
  if (typeof file.version !== "number" || file.version > VERSION) return null;
  const l = file.library;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
  return {
    ...EMPTY_LIBRARY,
    profiles: list(l.profiles) as unknown as Profile[],
    rules: list(l.rules) as unknown as Library["rules"],
    apps: list(l.apps) as unknown as Library["apps"],
  };
}
