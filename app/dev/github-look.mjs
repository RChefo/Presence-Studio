// The README on GitHub itself: pictures wide and on a phone, light and dark, without signing in, and a check of
// every link, picture and download of the README and the website. Run it after a release was published:
//   node dev/github-look.mjs   (into target/github)
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const repo = "https://github.com/RChefo/Presence-Studio";
const site = "https://rchefo.github.io/Presence-Studio/";
const out = resolve(import.meta.dirname, "../../target/github");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
const links = new Set();
let bad = 0;
await Promise.all(["light", "dark"].flatMap((colorScheme) => [[1280, "wide"], [390, "phone"]].flatMap(([width, name]) => [[repo, "readme"], [site, "site"]].map(async ([url, what]) => {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme, isMobile: name === "phone", hasTouch: name === "phone" });
  const page = await context.newPage();
  await page.goto(url);
  const part = page.locator(what === "readme" ? "article.markdown-body" : "body").first();
  await part.waitFor();
  const found = await part.evaluate(async (el) => {
    for (const d of el.querySelectorAll("details")) d.open = true;
    for (const x of el.querySelectorAll("img")) x.loading = "eager";
    await Promise.all([...el.querySelectorAll("img")].map((x) => x.decode().catch(() => {})));
    return { broken: [...el.querySelectorAll("img")].filter((x) => !x.naturalWidth && x.checkVisibility()).map((x) => x.currentSrc || x.src), wide: document.documentElement.scrollWidth - innerWidth, links: [...el.querySelectorAll("a[href]")].map((x) => x.href), titles: [...el.querySelectorAll("a img")].map((x) => x.alt) };
  });
  for (const l of found.links) links.add(l);
  for (const b of found.broken) (bad++, console.log("FAIL  picture", what, name, colorScheme, b));
  if (found.wide > 0) (bad++, console.log("FAIL ", what, name, colorScheme, "too wide by", found.wide));
  await part.screenshot({ path: join(out, `${what}-${name}-${colorScheme}.png`) });
  await context.close();
}))));
await browser.close();
const list = [...links].map((l) => l.split("#")[0]).filter((l, i, a) => /^https/.test(l) && a.indexOf(l) === i);
for (let i = 0; i < list.length; i += 8)
  await Promise.all(list.slice(i, i + 8).map(async (l) => {
    const a = await fetch(l, { method: /releases\/download/.test(l) ? "HEAD" : "GET" }).catch((e) => ({ status: e.message }));
    if (a.status !== 200) (bad++, console.log("FAIL ", a.status, l));
    else if (/releases\/download/.test(l)) console.log("ok    download", l.split("/").pop(), a.headers.get("content-length"));
  }));
console.log(bad ? `${bad} problems` : "no problems", `| ${list.length} links`);
process.exit(bad ? 1 : 0);
