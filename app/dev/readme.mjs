// Pictures of the README as GitHub lays it out, wide and on a phone, light and dark, to look at before publishing:
//   node dev/readme.mjs   (into target/readme)
// The styles are ours after GitHub's published sizes, not GitHub's page. The last look belongs to GitHub itself.
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../..");
const { marked } = createRequire(join(root, "website/build.mjs"))("marked");
const out = join(root, "target/readme");
mkdirSync(out, { recursive: true });
const css = `:root{color-scheme:light dark}body{margin:0;background:light-dark(#fff,#0d1117);color:light-dark(#1f2328,#f0f6fc);font:16px/1.5 -apple-system,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif}
main{max-width:830px;margin:auto;padding:32px;box-sizing:content-box}@media(max-width:700px){main{padding:16px}}
a{color:light-dark(#0969da,#4493f8);text-decoration:none}h2{font-size:1.5em;font-weight:600;line-height:1.25;margin:24px 0 16px;padding-bottom:.3em;border-bottom:1px solid light-dark(#d1d9e0b3,#3d444db3)}
p,ul,ol,table,details,blockquote{margin:0 0 16px}img{max-width:100%;box-sizing:content-box;vertical-align:middle}ul,ol{padding-left:2em}li+li{margin-top:.25em}
table{display:block;width:max-content;max-width:100%;overflow:auto;border-collapse:collapse}td,th{padding:6px 13px;border:1px solid light-dark(#d1d9e0,#3d444d)}tr:nth-child(2n){background:light-dark(#f6f8fa,#151b23)}
code{font:85% ui-monospace,Consolas,monospace;padding:.2em .4em;border-radius:6px;background:light-dark(#818b981f,#656c7633)}kbd{font:11px/10px ui-monospace,Consolas,monospace;padding:4px;border:1px solid light-dark(#d1d9e0b3,#3d444db3);border-radius:6px;background:light-dark(#f6f8fa,#151b23)}
blockquote{padding:0 1em;color:light-dark(#59636e,#9198a1);border-left:.25em solid light-dark(#d1d9e0,#3d444d)}summary{cursor:pointer}`;
const html = marked.parse(readFileSync(join(root, "README.md"), "utf8"));
const file = join(out, "readme.html");
writeFileSync(file, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><base href="${pathToFileURL(root)}/"><style>${css}</style><main>${html}</main>`);

const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
await Promise.all(["light", "dark"].flatMap((colorScheme) => [[1012, "wide"], [375, "phone"]].map(async ([width, name]) => {
  const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme });
  await page.goto(pathToFileURL(file).href);
  const problems = await page.evaluate(async () => {
    await Promise.all([...document.images].map((x) => x.decode().catch(() => {})));
    const ids = new Set([...document.querySelectorAll("h1,h2,h3")].map((h) => h.textContent.toLowerCase().replace(/[^\w\- ]/g, "").replaceAll(" ", "-")));
    return [
      ...[...document.images].filter((x) => !x.naturalWidth).map((x) => `no picture ${x.src}`),
      ...[...document.querySelectorAll('a[href^="#"]')].filter((a) => !ids.has(a.getAttribute("href").slice(1))).map((a) => `no heading ${a.getAttribute("href")}`),
      ...(document.documentElement.scrollWidth > innerWidth ? ["wider than the screen"] : []),
    ];
  });
  await page.screenshot({ path: join(out, `${name}-${colorScheme}.png`), fullPage: true });
  console.log(name, colorScheme, problems.length ? problems : "ok");
  if (problems.length) process.exitCode = 1;
})));
await browser.close();
