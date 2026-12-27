/** Pictures of the Discord preview: `node dev/discord-shots.mjs <folder>`. */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", "5298", "--bypass-lock"], { stdio: "ignore" });
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 1340, height: 900 }, deviceScaleFactor: 3 });
  page.on("pageerror", (e) => console.log(e.message));
  for (let i = 0; i < 50; i++) if (await page.goto("http://localhost:5298/dev/discord.html").then(() => true, () => new Promise((r) => setTimeout(r, 200)))) break;
  await page.locator("#onyx-list").waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const theme of ["dark", "light", "ash", "onyx"]) await page.locator("section").nth(["dark", "light", "ash", "onyx"].indexOf(theme)).screenshot({ path: join(out, `${theme}.png`), scale: "css" });
  await page.locator("#dark-full .dc-card").screenshot({ path: join(out, "card@3x.png") });
} finally {
  await browser.close();
  server.kill();
}
