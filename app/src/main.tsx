import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { flushDraft } from "./engine/draft";
import { start } from "./engine/store";
import { reveal } from "./lib/window";

const root = document.documentElement;
const visibility = () => root.toggleAttribute("data-hidden", document.hidden);
document.addEventListener("visibilitychange", visibility);
addEventListener("pagehide", flushDraft);
// Whatever lands beside a place for pictures would otherwise replace the page. Text can go into fields.
for (const type of ["dragover", "drop"])
  addEventListener(type, (e) => (e.target as Element | null)?.closest?.("input, textarea") || e.preventDefault());

root.dataset.motion = localStorage.getItem("motion") ?? "";

// Until the settings arrive, follow the system.
root.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

// Wait for the engine only briefly: it normally answers within a few milliseconds.
const ready = start();
void Promise.race([ready, new Promise((r) => setTimeout(r, 400))]).then(() => {
  createRoot(document.getElementById("root")!).render(<App />);
  // WebKit (Linux, macOS) draws no frames for a hidden window, so a timer has to do as well.
  const drawn = new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  void Promise.race([drawn, new Promise((r) => setTimeout(r, 100))]).then(reveal);
});
