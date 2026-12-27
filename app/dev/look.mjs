// Looks at the interface while working on it: the real engine and page in Edge, with sample profiles.
//   node dev/look.mjs serve                 keeps the page running (stop it with Ctrl C)
//   node dev/look.mjs shoot <folder> [name] takes the pictures listed below, or those that contain the name
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { SHOTS, fill } from "./look-shots.mjs";

const root = resolve(import.meta.dirname, "../..");
const [mode, out, only] = process.argv.slice(2);
const windows = process.platform === "win32";
const base = windows ? "\\\\.\\pipe\\ps-look" : "/tmp/ps-look";

if (mode === "serve") {
  const mock = spawn(join(root, `target/debug/examples/mock${windows ? ".exe" : ""}`), [`${base}-main`], { stdio: "ignore" });
  const env = { ...process.env, PRESENCE_STUDIO_APP_ID: "123456789012345678", PS_DATA: join(root, "target/look"), PRESENCE_STUDIO_DISCORD: base, PS_VITE_CACHE: join(root, "target/look-vite") };
  mkdirSync(join(root, "target/look/main"), { recursive: true });
  const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", "5399", "--bypass-lock"], { cwd: join(root, "app"), env, stdio: "inherit" });
  vite.on("exit", (code) => (mock.kill(), process.exit(code ?? 0)));
} else {
  const browser = await chromium.launch({ channel: windows ? "msedge" : undefined });
  const page = await browser.newPage({ viewport: { width: 1080, height: 720 }, deviceScaleFactor: 1.5 });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => console.log("error:", e.message));
  page.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && console.log("console:", m.text()));
  const url = "http://localhost:5399/?engine=main";
  const load = async (engine = "main") => {
    await page.goto(url.replace("main", engine), { timeout: 45_000 });
    await page.waitForFunction(() => window.studio?.get().status === "ready", null, { timeout: 20_000 });
    await page.evaluate(() => document.fonts.ready);
  };
  await load();
  await fill(page);
  mkdirSync(resolve(out), { recursive: true });
  for (const shot of SHOTS.filter((s) => !only || new RegExp(only).test(s.name))) {
    try {
      await load(shot.engine);
      if (shot.engine) await fill(page, false); // Nothing answers for Discord there.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: shot.width ?? 1080, height: shot.height ?? 720 });
      await page.evaluate(async ({ theme, zoom, onboarded }) => {
        const { settings } = await window.studio.call("load");
        localStorage.clear();
        await window.studio.call("setSettings", { settings: { ...settings, onboarded, appearance: { ...settings.appearance, theme, textSize: zoom } } });
      }, { theme: shot.theme ?? "dark", zoom: shot.zoom ?? 100, onboarded: shot.onboarded ?? true });
      await load(shot.engine);
      const undo = await shot.act?.(page);
      await page.waitForTimeout(400);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) console.log(`${shot.name}: ${wide}px too wide`);
      await page.screenshot({ path: join(resolve(out), `${shot.name}.png`) });
      if (typeof undo === "function") await undo();
      console.log(shot.name);
    } catch (e) {
      console.log(`FAILED ${shot.name}: ${e.message.split("\n")[0]}`);
    }
  }
  await browser.close();
}
