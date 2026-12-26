/** Draws `../icon.svg` as PNG in every size the stores and toolbars need. Run it by hand. */

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const svg = await readFile(here("../icon.svg"), "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const page = await browser.newPage();

async function draw(size, file) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await writeFile(here(file), await page.screenshot({ omitBackground: true }));
}

for (const size of [16, 32, 48, 128]) await draw(size, `icons/${size}.png`);
await draw(256, "../vscode/icon.png");
await browser.close();
