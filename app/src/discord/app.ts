import { useEffect, useState } from "react";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { discordApp } from "@/lib/native";

/** Names and images that Discord told us earlier. Nothing is asked here without a click. */
const NAMES = "app-names";
const names = (): Record<string, string> => JSON.parse(localStorage.getItem(NAMES) ?? "{}");

export function rememberAppName(id: string, name: string) {
  localStorage.setItem(NAMES, JSON.stringify({ ...names(), [id]: name }));
  dispatchEvent(new Event(NAMES));
}
export function useAppName(id: string): string | null {
  const [, update] = useState({});
  useEffect(() => {
    const changed = () => update({});
    addEventListener(NAMES, changed);
    return () => removeEventListener(NAMES, changed);
  }, []);
  return names()[id] ?? null;
}

/** The name Discord shows for an activity without one. The engine always sends one with the shared application. */
export function useOwnName(appId = ""): string {
  const shared = useModel((m) => m.state.builtInApp && !m.settings.appId) && !appId;
  const name = useAppName(appId);
  return name ?? (shared ? t.app : t.card.ownName);
}

const asked = new Set<string>();
export const allowAssets = (id: string) => asked.add(id);

/** The address of a picture that belongs to the Discord application. */
export function useAsset(appId: string, key: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!key || !asked.has(appId)) return;
    let on = true;
    discordApp(appId).then(
      (app) => {
        const asset = app.assets.find((a) => a.name === key);
        if (on && asset) setSrc(`https://cdn.discordapp.com/app-assets/${appId}/${asset.id}.png?size=256`);
      },
      () => {},
    );
    return () => void (on = false);
  }, [appId, key]);
  return src;
}
