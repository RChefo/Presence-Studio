// Takes the pictures for the README from the built app, in its real window:
//   node dev/package.mjs && cargo build -p presence-discord --example mock && node dev/pictures.mjs
//
// It runs with its own data folder and a stand-in for Discord, so it never touches yours.
// Windows only, because only WebView2 can be driven from outside. Frames of the demo go to
// target/pictures/demo; `python app/dev/demo.py` turns them into docs/images/demo.gif.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const out = join(root, "docs/images");
const work = join(root, "target/pictures");
mkdirSync(out, { recursive: true });
mkdirSync(join(work, "demo"), { recursive: true });
const data = mkdtempSync(join(work, "data-"));
const pipe = `\\\\.\\pipe\\ps-pictures-${process.pid}`;
const port = 9400 + (process.pid % 200);
const env = { ...process.env, PRESENCE_STUDIO_DIR: data, PRESENCE_STUDIO_DISCORD: pipe, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` };
const mock = spawn(join(root, "target/debug/examples/mock.exe"), [pipe], { stdio: "ignore" });
const app = spawn(join(root, "target/dist/presence-studio.exe"), [], { env, stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let browser;
for (let i = 0; i < 100 && !browser; i++) {
  await wait(100);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined);
}

const none = { appId: "", kind: "playing", name: "", details: "", detailsUrl: "", state: "", stateUrl: "", display: "name", large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [], timer: { type: "elapsed" }, party: null };
const art = (name, text = "") => ({ src: `https://cdn.jsdelivr.net/gh/RChefo/Presence-Studio@art-1/art/${name}.png`, text, url: "" });
const PROFILES = [
  ["Coding", "coding", { name: "Atlas", details: "Refactoring the parser", state: "Two tests to go", large: art("coding", "Four peaks at night"), party: { size: 2, max: 4 }, buttons: [{ label: "View repository", url: "https://example.com/atlas" }] }],
  ["Designing", "designing", { name: "Welcome flow", details: "Onboarding, third pass", state: "Moving one line for an hour", large: art("designing"), buttons: [{ label: "Portfolio", url: "https://example.com" }] }],
  ["Studying", "studying", { name: "Exam prep", details: "Linear algebra, chapter 6", state: "Back at 18:00", timer: { type: "countdown", minutes: 45 }, large: art("studying") }],
  ["Gaming", "gaming", { name: "Moss & Ember", details: "The Drowned Library", large: art("gaming") }],
  ["Music", "music", { kind: "listening", name: "Longwave", details: "Slow Tide", state: "Paper Harbour", large: art("music", "Low Season, side A") }],
  ["Streaming", "streaming", { kind: "watching", name: "mara, live", details: "Building a keyboard from scratch", large: art("streaming") }],
];

let failed = false;
try {
  if (!browser) throw new Error("the window did not open");
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(8000);
  await page.getByRole("button", { name: "Start", exact: true }).waitFor();

  // Fill the library over the same connection the page uses.
  const { connect } = await import("node:net");
  const { readFileSync } = await import("node:fs");
  const socket = connect(readFileSync(join(data, "endpoint"), "utf8"));
  const answers = new Map();
  let rest = "";
  socket.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop();
    for (const line of lines) {
      const m = JSON.parse(line);
      if (m.id) answers.get(m.id)?.(m);
    }
  });
  let id = 0;
  const call = (method, params) =>
    new Promise((done, fail) => {
      answers.set(++id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.ok)));
      socket.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  socket.write(`${JSON.stringify({ protocol: 1, role: "interface", name: "pictures" })}\n`);
  const { settings } = await call("load");
  await call("setSettings", { settings: { ...settings, onboarded: true, appId: "123456789012345678", detection: { ...settings.detection, enabled: true }, updates: { ...settings.updates, automatic: false } } });
  const p = {};
  for (const [name, icon, a] of PROFILES)
    p[name] = (await call("saveProfile", { profile: { id: "", name, icon, color: "teal", category: "", favorite: false, shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0, activity: { ...none, ...a } } })).id;
  const open = { hideName: false, hideDetails: false };
  await call("setApps", { apps: [
    { id: "vscode", name: "Visual Studio Code", keys: [], profile: p.Coding, ignored: false, privacy: open },
    { id: "figma", name: "Figma", keys: [], profile: p.Designing, ignored: false, privacy: { ...open, hideDetails: true } },
    { id: "custom:keepass.exe", name: "KeePass", keys: ["keepass.exe"], profile: null, ignored: true, privacy: open },
  ] });
  const rule = { id: "", name: "", enabled: true, trigger: null, join: "all", conditions: [], delayS: 0, cooldownS: 0 };
  await call("setRules", { rules: [
    { ...rule, conditions: [{ type: "timeBetween", from: 540, to: 1020, days: 31 }, { type: "appActive", app: "vscode" }], action: { type: "activate", profile: p.Coding } },
    { ...rule, enabled: false, name: "Evenings", conditions: [{ type: "timeBetween", from: 1140, to: 60, days: 127 }], action: { type: "rotate", profiles: [p.Gaming, p.Music, p.Studying], minutes: 20, order: "random" } },
    { ...rule, enabled: false, conditions: [{ type: "idleFor", minutes: 15 }], action: { type: "pause" } },
  ] });
  await call("activate", { id: p.Designing, hold: { type: "untilResumed" } });

  const cdp = await page.context().newCDPSession(page);
  const look = async (scheme, scale) => {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1080, height: 720, deviceScaleFactor: scale, mobile: false });
    await call("setSettings", { settings: { ...(await call("load")).settings, appearance: { ...settings.appearance, theme: scheme } } });
    await page.reload();
    await page.getByRole("region", { name: "Draft", exact: true }).waitFor();
    await wait(900);
  };
  const tab = async (name) => {
    await page.locator("header").getByRole("button", { name, exact: true }).click();
    await page.mouse.move(540, 715);
    await wait(500);
  };
  const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });

  for (const scheme of ["dark", "light"]) {
    await look(scheme, 2);
    await shot(`studio-${scheme}`);
    if (scheme === "light") continue;
    for (const name of ["Profiles", "Templates", "Automations", "Apps", "Settings"]) {
      await tab(name);
      await shot(name.toLowerCase());
    }
  }

  // The demo: change one line, show it to others.
  await look("dark", 1);
  rmSync(join(work, "demo"), { recursive: true });
  mkdirSync(join(work, "demo"));
  let frame = 0;
  const film = (hold = 1) => page.screenshot({ path: join(work, "demo", `${String(frame++).padStart(3, "0")}-${hold}.png`) });
  await film(12);
  await page.getByRole("button", { name: /^Coding/ }).first().click();
  await wait(400);
  await film(10);
  const details = page.getByRole("combobox", { name: "Details" });
  await details.click();
  await page.keyboard.press("Control+A");
  await film(4);
  for (const letter of "Writing the tests first") {
    await page.keyboard.type(letter);
    await wait(30);
    await film();
  }
  await film(8);
  await page.getByRole("button", { name: /^(Go live|Show|Put live)/ }).first().hover();
  await film(4);
  await page.keyboard.press("Control+Enter");
  for (let i = 0; i < 6; i++) {
    await film();
    await wait(60);
  }
  await wait(900);
  await film(24);
  socket.end();
} catch (e) {
  failed = true;
  console.error(e.message);
  await browser?.contexts()[0].pages()[0]?.screenshot({ path: join(work, "failed.png") }).catch(() => {});
}
app.kill();
execFileSync(join(root, "target/dist/presence-engine.exe"), ["--quit"], { env });
mock.kill();
await wait(1000);
rmSync(data, { recursive: true, force: true, maxRetries: 5 });
process.exit(failed ? 1 : 0);
