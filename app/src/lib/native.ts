import { invoke } from "@tauri-apps/api/core";
import { inApp } from "@/engine/transport";

/** What the window can do outside of the engine. In a plain browser there are simple stand-ins. */

export interface DiscordApp {
  name: string;
  assets: { id: string; name: string }[];
}

export async function saveFile(title: string, name: string, contents: string): Promise<boolean> {
  if (inApp) return invoke("save_file", { title, name, contents });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
  return true;
}

export async function openFile(title: string): Promise<string | null> {
  if (inApp) return invoke("open_file", { title });
  return new Promise((done) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.oncancel = () => done(null);
    input.onchange = async () => done((await input.files?.[0]?.text()) ?? null);
    input.click();
  });
}

export const pickProgram = (title: string): Promise<string | null> =>
  inApp ? invoke("pick_program", { title }) : Promise.resolve(null);

const icons = new Map<string, Promise<string | null>>();
export function programIcon(path: string) {
  let icon = icons.get(path);
  if (!icon) {
    icon = inApp && path ? invoke<string | null>("program_icon", { path }).catch(() => null) : Promise.resolve(null);
    icons.set(path, icon);
  }
  return icon;
}

/** What the maker calls the program, for example "Windows Terminal". */
export const programName = (path: string): Promise<string | null> =>
  inApp && path ? invoke<string | null>("program_name", { path }).catch(() => null) : Promise.resolve(null);

export function openLink(url: string) {
  if (inApp) void invoke("open_link", { url });
  else window.open(url, "_blank", "noopener");
}
export const openDataFolder = () => (inApp ? invoke("open_data_folder") : Promise.resolve());

const apps = new Map<string, Promise<DiscordApp>>();
/** Ask Discord for an application's name and images. Only ever called after a click. */
export function discordApp(id: string, fresh = false) {
  let app = fresh ? undefined : apps.get(id);
  if (!app) {
    app = inApp ? invoke<DiscordApp>("discord_app", { id }) : Promise.reject(new Error("not in the app"));
    app.catch(() => apps.delete(id));
    apps.set(id, app);
  }
  return app;
}

export const windowAction = async (action: "minimize" | "toggleMaximize" | "close") => {
  if (!inApp) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow()[action]();
};

export const platform = navigator.userAgent.includes("Windows")
  ? "windows"
  : navigator.userAgent.includes("Mac")
    ? "macos"
    : "linux";
