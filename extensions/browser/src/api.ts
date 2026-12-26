/** Firefox has promises only on `browser`, older Chromium has only `chrome`. */
export const api: typeof chrome = (globalThis as { browser?: typeof chrome }).browser ?? chrome;
