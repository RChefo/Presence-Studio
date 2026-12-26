import { CATEGORIES, type Template, readTemplate } from "./format";

const files = import.meta.glob<unknown>("../../../templates/*.json", { eager: true, import: "default" });

/** The starting set, in this order. */
export const STARTERS = ["coding", "gaming", "studying", "working", "designing", "streaming", "music", "watching", "reading", "custom"];
const rank = (x: Template) => CATEGORIES.indexOf(x.category) * 100 + (STARTERS.includes(x.id) ? 0 : 1);

/** Templates that ship with the app. They pass the same check as any other. */
export const catalogue: Template[] = Object.entries(files)
  .map(([path, file]) => {
    const read = readTemplate(file);
    if (!read.ok) throw new Error(`${path}: ${read.problem}`);
    return read.template;
  })
  .sort((a, b) => rank(a) - rank(b));

export const starter = (id: string) => catalogue.find((x) => x.id === id);
