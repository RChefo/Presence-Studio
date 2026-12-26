import { en, type Messages } from "./en";

interface Locale {
  name: string;
  dir: "ltr" | "rtl";
  messages: Messages;
}

/** Adding a language: import its messages here and give its direction. */
export const locales: Record<string, Locale> = {
  en: { name: "English", dir: "ltr", messages: en },
};

/** The current language. Switching reloads the window, so texts can be read outside of React. */
let current = "en";
export let t: Messages = en;

export function setLocale(wanted: string) {
  const system = navigator.language.split("-")[0] ?? "en";
  current = [wanted, system, "en"].find((l) => l in locales) ?? "en";
  const locale = locales[current] as Locale;
  t = locale.messages;
  const forced = import.meta.env.DEV ? new URLSearchParams(location.search).get("dir") : null;
  document.documentElement.lang = current;
  document.documentElement.dir = forced ?? locale.dir;
}

export const direction = () => (document.documentElement.dir === "rtl" ? "rtl" : "ltr");
export const locale = () => current;
