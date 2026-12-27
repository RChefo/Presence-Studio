// Turns the pages in docs/art into the composed pictures of the README, light and dark: node dev/art.mjs
// They show the pictures of the app that dev/pictures.mjs took, so run that first. Needs ImageMagick.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../..");
const work = join(root, "target/pictures");
mkdirSync(work, { recursive: true });
const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
await Promise.all([["hero", 1600, 1056], ["hero-phone", 600, 540, "hero"], ["before-after", 1080, 460], ["before-after-phone", 420, 700, "before-after"], ["gallery", 1080, 576], ["gallery-phone", 420, 916, "gallery"], ["switches", 1032, 360, "automatic"], ["your-picture", 724, 563, "upload"]].map(async ([name, width, height, source = name]) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  for (const theme of ["dark", "light"]) {
    await page.goto(`${pathToFileURL(join(root, "docs/art", `${source}.html`))}?theme=${theme}${name.endsWith("phone") ? "&phone=1" : ""}`);
    const missing = await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((x) => x.decode().catch(() => {})));
      return [...document.images].filter((x) => !x.naturalWidth).map((x) => x.src);
    });
    if (missing.length) throw new Error(`missing: ${missing}`);
    const png = join(work, `${name}-${theme}.png`);
    await page.screenshot({ path: png, omitBackground: name === "your-picture" });
    execFileSync("magick", [png, "-quality", "86", "-define", "webp:method=6", join(root, "docs/images", `${name}-${theme}.webp`)]);
    // The picture that other sites show beside a link to the website.
    if (name === "hero" && theme === "light") execFileSync("magick", [png, "-gravity", "north", "-crop", "3200x1600+0+0", "+repage", "-resize", "1280x640", "-colors", "255", `PNG8:${join(root, "docs/images/social.png")}`]);
    console.log(name, theme);
  }
}));
await browser.close();
