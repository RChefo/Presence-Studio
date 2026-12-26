// Measures how smoothly the packaged window draws: node dev/frames.mjs [folder with the programs]
//
// Own data folder and a stand-in for Discord. Leave the mouse alone while it runs. Windows only.
// The result goes to bench/results/frames.json.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const bin = resolve(process.argv[2] ?? join(root, "target/dist"));
mkdirSync(join(root, "target/frames"), { recursive: true });
const data = mkdtempSync(join(root, "target/frames/data-"));
const pipe = `\\\\.\\pipe\\ps-frames-${process.pid}`;
const port = 9200 + (process.pid % 150);
const env = { ...process.env, PRESENCE_STUDIO_DIR: data, PRESENCE_STUDIO_DISCORD: pipe, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mock = spawn(join(root, "target/debug/examples/mock.exe"), [pipe], { stdio: "ignore" });
const app = spawn(join(bin, "presence-studio.exe"), [], { env, stdio: "ignore" });
const ended = new Promise((r) => app.once("exit", r));

let browser;
for (let i = 0; i < 100 && !browser; i++) browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => sleep(100));
const page = browser.contexts()[0].pages()[0];
page.setDefaultTimeout(8000);
const button = (name) => page.getByRole("button", { name, exact: true });
const tab = (name) => page.getByRole("navigation").first().getByText(name, { exact: true }).click();

/** Time between frames, and tasks over 50 ms, while `act` runs. */
async function record(act) {
  await page.evaluate(() => {
    const w = (window.__frames = { times: [], long: [], id: 0 });
    w.watch = new PerformanceObserver((l) => w.long.push(...l.getEntries().map((e) => Math.round(e.duration))));
    w.watch.observe({ entryTypes: ["longtask"] });
    let before = 0;
    const next = (t) => {
      if (before) w.times.push(t - before);
      before = t;
      w.id = requestAnimationFrame(next);
    };
    w.id = requestAnimationFrame(next);
  });
  await act();
  await sleep(200);
  const { times, long } = await page.evaluate(() => {
    const w = window.__frames;
    cancelAnimationFrame(w.id);
    w.watch.disconnect();
    return { times: w.times, long: w.long };
  });
  const s = times.toSorted((a, b) => a - b);
  const at = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1);
  return { frames: s.length, median_ms: at(0.5), p95_ms: at(0.95), p99_ms: at(0.99), max_ms: at(1), over_16_7_pct: +((100 * times.filter((x) => x > 17.2).length) / s.length).toFixed(2), over_34: times.filter((x) => x > 34).length, long_tasks: long };
}

/** Puts a library into the engine, the way the interface does. */
async function fill(count) {
  const socket = connect(readFileSync(join(data, "endpoint"), "utf8").trim());
  const send = (v) => socket.write(`${JSON.stringify(v)}\n`);
  send({ protocol: 1, role: "interface", name: "Benchmark" });
  const activity = { name: "Atlas", details: "Refactoring the parser", state: "Tests first" };
  const profiles = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `Profile ${i}`, activity }));
  send({ id: 1, method: "import", params: { library: { version: 1, profiles }, replace: true } });
  await new Promise((done, failed) => {
    let text = "";
    socket.on("data", (d) => {
      const answer = (text += d).split("\n").find((l) => l.startsWith('{"id":1,') || l.includes('"id":1,"'));
      if (answer) answer.includes('"error"') ? failed(new Error(answer.slice(0, 200))) : done();
    });
    socket.on("error", failed);
  });
  socket.destroy();
}

const result = {};
try {
  await button("Start").click();
  await page.getByLabel("Application ID").fill("123456789012345678");
  await button("Next").click();
  await button("Coding").click();
  await button("Next").click();
  await page.getByRole("button", { name: /Open the studio|Finish|Done/ }).click();
  await page.getByRole("region", { name: "Draft", exact: true }).waitFor();
  await sleep(1500);
  const pages = ["Profiles", "Templates", "Automations", "Apps", "Settings", "Studio"];
  for (const p of pages) await tab(p); // Loaded once, as after the first minute of use.
  result["nothing happens"] = await record(() => sleep(2000));
  result["24 page changes"] = await record(async () => {
    for (let i = 0; i < 24; i++) await tab(pages[i % 6]), await sleep(60);
  });
  await page.getByLabel("Name", { exact: true }).first().click();
  result["typing 120 letters"] = await record(() => page.keyboard.type("Refactoring the parser once more. ".repeat(4).slice(0, 120), { delay: 25 }));

  await fill(2000);
  await page.reload();
  await page.getByRole("region", { name: "Draft", exact: true }).waitFor();
  await tab("Profiles");
  await sleep(1500);
  const list = await page.locator("main ul").first().boundingBox();
  await page.mouse.move(list.x + 300, list.y + 200);
  result["wheel over 2,000 profiles"] = await record(async () => {
    for (let i = 0; i < 80; i++) await page.mouse.wheel(0, 300), await sleep(20);
  });
  writeFileSync(join(root, "bench/results/frames.json"), JSON.stringify(result, null, 1) + "\n");
  console.table(result);
} finally {
  execFileSync(join(bin, "presence-engine.exe"), ["--quit"], { env });
  await Promise.race([ended, sleep(4000)]);
  mock.kill();
}
process.exit(0);
