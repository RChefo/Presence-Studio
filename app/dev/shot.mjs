// Takes pictures of the running dev server: node dev/shot.mjs <script.mjs> 
// The script exports default async ({ page, shot, call }) => {}.
import { chromium } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const out = resolve(import.meta.dirname, "../../target/ui/shots");
const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext({ viewport: { width: +(process.env.W ?? 1080), height: +(process.env.H ?? 720) }, deviceScaleFactor: 1.5, colorScheme: process.env.SCHEME ?? "dark" });
const page = await context.newPage();
page.setDefaultTimeout(4000);
page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log(m.type(), m.text().slice(0, 600)));
page.on("pageerror", (e) => console.log("pageerror", e.message));
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
try {
  await (await import(pathToFileURL(resolve(process.argv[2])))).default({ page, shot, context });
} catch (e) { console.log("FAILED", e.message.slice(0, 1200)); await shot("failed"); }
await browser.close();
