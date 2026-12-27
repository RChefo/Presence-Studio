// Checks the built website: layout at common widths, barriers, dead links, the demo. node dev/site-check.mjs
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../..");
const site = join(root, "website/dist");
const shots = join(root, "target/site");
mkdirSync(shots, { recursive: true });
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const pages = readdirSync(site).filter((f) => f.endsWith(".html"));
let bad = 0;
const fail = (...m) => (bad++, console.log("FAIL ", ...m));

for (const f of pages) {
  const html = readFileSync(join(site, f), "utf8");
  for (const [, href] of html.matchAll(/(?:href|src|srcset)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|#)/.test(href)) continue;
    const [path, hash] = href.split("#");
    if (!existsSync(join(site, path))) fail(f, "links to missing", href);
    else if (hash && !readFileSync(join(site, path), "utf8").includes(`id="${hash}"`)) fail(f, "links to missing part", href);
  }
}
const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined, args: ["--allow-file-access-from-files"] });
for (const colorScheme of ["light", "dark"]) {
  const page = await browser.newPage({ colorScheme, bypassCSP: true });
  page.on("console", (m) => m.type() === "error" && fail("console", m.text()));
  for (const f of pages) {
    await page.goto(pathToFileURL(join(site, f)).href);
    for (const width of [320, 375, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) fail(f, width, "is too wide by", wide);
      if (f === "index.html" && width === 320) {
        const broken = await page.evaluate(async () => {
          for (const x of document.images) x.loading = "eager";
          await Promise.all([...document.images].map((x) => x.decode().catch(() => {})));
          return [...document.images].filter((x) => !x.naturalWidth).map((x) => x.src);
        });
        for (const x of broken) fail("a picture does not load", x);
      }
      if (["index.html", "guide.html"].includes(f) && [375, 768, 1440].includes(width)) await page.screenshot({ path: join(shots, `${f.slice(0, -5)}-${colorScheme}-${width}.png`), fullPage: f === "index.html" });
    }
    await page.evaluate(axe);
    const found = await page.evaluate(() => window.axe.run().then((r) => r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).slice(0, 3)}`)));
    for (const v of found) fail(f, colorScheme, v);
  }
  await page.close();
}
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(pathToFileURL(join(site, "index.html")).href);
await page.getByLabel("First line").fill("Writing the tests");
await page.getByRole("button", { name: "Apply" }).click();
if ((await page.locator("#live-details").textContent()) !== "Writing the tests" || (await page.locator("#go").textContent()).trim() !== "Applied") fail("the demo does not go live");
await page.screenshot({ path: join(shots, "demo.png") });
await browser.close();
console.log(bad ? `${bad} problems` : `${pages.length} pages without a problem`);
process.exit(bad ? 1 : 0);
