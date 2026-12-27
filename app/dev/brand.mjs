// Draws every picture file from its source: node dev/brand.mjs
// - art/*.png            the images that Discord loads (1024 px)
// - src-tauri/icons      the application icon, then all sizes through `tauri icon`
// The pictures of the README come from dev/pictures.mjs and dev/art.mjs.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { DRAWINGS } from "../src/art/drawings.ts";

const root = resolve(import.meta.dirname, "../..");
const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
async function draw(svg, path) {
  await page.setContent(`<style>*{margin:0}svg{display:block;width:1024px;height:1024px}</style>${svg}`);
  await page.screenshot({ path, omitBackground: true });
}

mkdirSync(`${root}/art`, { recursive: true });
for (const [name, body] of Object.entries(DRAWINGS))
  await draw(`<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${body}</svg>`, `${root}/art/${name}.png`);

/** The same shape as `Mark` in src/art/index.tsx and the tray icon in crates/engine/src/tray.rs. */
const mark = `<path fill="#ff6541" d="M56 8h112q48 0 48 48v49a83 83 0 0 0-111 111H56Q8 216 8 168V56Q8 8 56 8Z"/><circle cx="186" cy="186" r="62" fill="#ffcf54"/><circle cx="186" cy="186" r="24" fill="#352040"/>`;
const svg = (body) => `<svg viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
await draw(svg(mark), `${root}/target/icon.png`);
// macOS expects a tile with a margin around it.
await draw(svg(`<rect x="25" y="25" width="206" height="206" rx="46" fill="#fff4e4"/><g transform="translate(53 53) scale(.585)">${mark}</g>`), `${root}/target/icon-macos.png`);
await draw(svg(`<rect width="256" height="256" fill="#26213e"/><g transform="translate(42 42) scale(.672)">${mark}</g>`), `${root}/art/presence-studio.png`);
await browser.close();

const tauri = (source, out) =>
  execFileSync(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", "icon", source, "-o", out], { cwd: `${root}/app`, stdio: "ignore" });
tauri(`${root}/target/icon.png`, `${root}/target/icons`);
tauri(`${root}/target/icon-macos.png`, `${root}/target/icons-macos`);
const { copyFileSync } = await import("node:fs");
for (const f of ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "icon.ico"]) copyFileSync(`${root}/target/icons/${f}`, `${root}/app/src-tauri/icons/${f}`);
copyFileSync(`${root}/target/icons-macos/icon.icns`, `${root}/app/src-tauri/icons/icon.icns`);
for (const d of ["icons", "icons-macos"]) rmSync(`${root}/target/${d}`, { recursive: true });
