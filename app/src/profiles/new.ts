import type { Activity } from "@bindings/Activity";
import { edit } from "@/engine/draft";
import { get } from "@/engine/store";
import { t } from "@/i18n";
import { createProfile } from "@/studio/actions";

export const EMPTY_ACTIVITY: Activity = {
  appId: "",
  kind: "playing",
  name: "",
  details: "",
  detailsUrl: "",
  state: "",
  stateUrl: "",
  display: "name",
  large: { src: "", text: "", url: "" },
  small: { src: "", text: "", url: "" },
  buttons: [],
  timer: { type: "elapsed" },
  party: null,
};

/** `Profile`, then `Profile 2` and so on. */
export function freeName(wanted: string) {
  const names = new Set(get().library.profiles.map((p) => p.name));
  if (!names.has(wanted)) return wanted;
  let n = 2;
  while (names.has(`${wanted} ${n}`)) n++;
  return `${wanted} ${n}`;
}

export async function newProfile() {
  const p = await createProfile({
    name: freeName(t.studio.newProfile),
    icon: "custom",
    color: "teal",
    category: "",
    favorite: false,
    shortcut: "",
    subject: "",
    activity: EMPTY_ACTIVITY,
  });
  if (p) edit(p.id);
}
