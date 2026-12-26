// Draws every picture file from its source: node dev/brand.mjs
// - art/*.png            the images that Discord loads (1024 px)
// - src-tauri/icons      the application icon, then all sizes through `tauri icon`
// - docs/images/hero.png  the top of the README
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

/** The tray icon (crates/engine/src/tray.rs) uses the same grid of 16. */
const mark = `<path fill="#f4f4f1" d="M2 2h9v2H4v5h1v2H2z M9 4h2v1H9z"/><path fill="#ffa21a" d="M6 6h8v8H6z"/>`;
const icon = (inset, radius) => `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
  <rect x="${inset}" y="${inset}" width="${16 - 2 * inset}" height="${16 - 2 * inset}" rx="${radius}" fill="#2a2b2d"/>
  <g transform="translate(8 8) scale(${(16 - 2 * inset) / 16}) translate(-8 -8)">${mark}</g></svg>`;
await draw(icon(0, 2.4), `${root}/target/icon.png`);
// macOS expects a margin around the tile and rounder corners.
await draw(icon(1.6, 2.9), `${root}/target/icon-macos.png`);
await draw(`<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><rect width="16" height="16" fill="#2a2b2d"/>${mark}</svg>`, `${root}/art/presence-studio.png`);
await browser.close();

const tauri = (source, out) =>
  execFileSync(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", "icon", source, "-o", out], { cwd: `${root}/app`, stdio: "ignore" });
tauri(`${root}/target/icon.png`, `${root}/target/icons`);
tauri(`${root}/target/icon-macos.png`, `${root}/target/icons-macos`);
const { copyFileSync } = await import("node:fs");
for (const f of ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "icon.ico"]) copyFileSync(`${root}/target/icons/${f}`, `${root}/app/src-tauri/icons/${f}`);
copyFileSync(`${root}/target/icons-macos/icon.icns`, `${root}/app/src-tauri/icons/icon.icns`);
for (const d of ["icons", "icons-macos"]) rmSync(`${root}/target/${d}`, { recursive: true });

// The picture at the top of the README.
const wide = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
const sheet = await wide.newPage({ viewport: { width: 1600, height: 640 } });
await sheet.goto(`file://${root}/app/dev/hero.html`);
await sheet.evaluate(() => document.fonts.ready);
mkdirSync(`${root}/docs/images`, { recursive: true });
await sheet.screenshot({ path: `${root}/docs/images/hero.png` });
await wide.close();
