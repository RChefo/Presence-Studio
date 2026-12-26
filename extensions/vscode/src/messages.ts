import texts from "../package.nls.json" with { type: "json" };

export type Key = keyof typeof texts;

/** Every text of this extension is in `package.nls.json`, which the manifest uses as well. */
export const t = (key: Key): string => texts[key];
