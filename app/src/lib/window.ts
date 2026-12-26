import { inApp } from "@/engine/transport";

/** Show the window after its first paint, so that nobody sees an empty frame. */
export async function reveal() {
  if (!inApp) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().show();
}

export async function raise() {
  if (!inApp) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const w = getCurrentWindow();
  await w.unminimize();
  await w.show();
  await w.setFocus();
}

/** The user chose Quit in the tray. */
export async function quit() {
  if (!inApp) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().close();
}
