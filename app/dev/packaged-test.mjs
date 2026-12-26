// Uses the packaged app the way a person does: node dev/packaged-test.mjs [folder with the programs]
//
// Runs on its own data folder and a stand-in for Discord. Windows only.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const bin = resolve(process.argv[2] ?? join(root, "target/dist"));
mkdirSync(join(root, "target/packaged"), { recursive: true });
const data = mkdtempSync(join(root, "target/packaged/data-"));
const pipe = `\\\\.\\pipe\\ps-packaged-${process.pid}`;
const port = 9700 + (process.pid % 200);
const env = { ...process.env, PRESENCE_STUDIO_DIR: data, PRESENCE_STUDIO_DISCORD: pipe, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` };

let bad = 0;
const check = (ok, what, detail = "") => {
  console.log(ok ? "ok   " : "FAIL ", what, detail);
  if (!ok) bad++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await test()) return true;
  return false;
};
/** Processes that belong to this run, by its data folder or its program folder. */
const processes = () =>
  JSON.parse(
    execFileSync("powershell", ["-NoProfile", "-Command", `ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ($_.ExecutablePath -like '${bin}*' -or $_.CommandLine -like '*${data}*') } | Select-Object Name, ProcessId)`], { encoding: "utf8" }) || "[]",
  );
const engineId = () => processes().find((p) => p.Name === "presence-engine.exe")?.ProcessId;

const before = processes();
if (before.length) throw new Error(`programs of this folder are already running: ${before.map((p) => p.ProcessId)}`);

const mock = spawn(join(root, "target/debug/examples/mock.exe"), [pipe], { stdio: ["ignore", "pipe", "ignore"] });
let received = "";
mock.stdout.on("data", (d) => (received += d));

async function open() {
  const app = spawn(join(bin, "presence-studio.exe"), [], { env, stdio: "ignore" });
  const ended = new Promise((r) => app.once("exit", (code) => r(code)));
  let browser;
  await until(async () => (browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined)), 15000);
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(6000);
  const problems = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  return { page, ended, problems };
}
const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => "still there")]);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const invoke = (page, name, args) => page.evaluate(([n, a]) => window.__TAURI_INTERNALS__.invoke(n, a).then((v) => v, (e) => `refused: ${e}`), [name, args]);
const draft = (page) => page.getByRole("region", { name: "Draft", exact: true });

let page;
try {
  let w = await open();
  page = w.page;
  await button(page, "Start").click();
  await page.getByLabel("Application ID").fill("123456789012345678");
  await button(page, "Next").click();
  await button(page, "Coding").click();
  await button(page, "Next").click();
  await page.getByRole("button", { name: /Open the studio|Finish|Done/ }).click();
  await draft(page).waitFor();
  check(true, "first start");

  await page.keyboard.press("Control+Enter");
  check(await until(() => received.includes("\n{")), "going live reaches Discord");

  await page.reload();
  check(await draft(page).waitFor().then(() => true, () => false), "loading the page again keeps the connection");

  // Changes are written a second after they are made. A crash before that loses them.
  check(await until(() => existsSync(join(data, "library.json"))), "the new profile is on disk");
  const first = engineId();
  process.kill(first);
  check(await until(() => (engineId() ?? first) !== first, 8000), "an engine that crashed comes back");
  await sleep(500);
  check(await draft(page).isVisible(), "and the window stays as it was");

  check((await invoke(page, "program_name", { path: "C:\\Windows\\explorer.exe" })) === "Windows Explorer", "names of programs");
  check(String(await invoke(page, "program_icon", { path: "C:\\Windows\\explorer.exe" })).startsWith("data:image/png"), "icons of programs");
  check(String(await invoke(page, "open_link", { url: "file:///c:/" })).startsWith("refused"), "links to files are refused");
  // Asks Discord for an application that does not exist. Offline, there is no answer.
  const asked = String(await invoke(page, "discord_app", { id: "123456789012345678" }));
  check(/^refused: (Discord answered 4\d\d|no answer)$/.test(asked), "asking Discord about an application", asked);
  check(w.problems.filter((p) => !/engine|lost/i.test(p)).length === 0, "no errors in the page", w.problems.join(" | ").slice(0, 300));

  await button(page, "Close").click();
  check((await within(w.ended, 5000)) === 0, "closing the window ends its program");
  // WebView2 takes a moment to end its own processes.
  await until(() => processes().length === 1);
  check(processes().map((p) => p.Name).join() === "presence-engine.exe", "only the engine goes on", processes().map((p) => p.Name).join());

  w = await open();
  page = w.page;
  await draft(page).waitFor();
  check(true, "opening it again");
  execFileSync(join(bin, "presence-engine.exe"), ["--quit"], { env });
  check((await within(w.ended, 5000)) === 0, "quitting ends the window too");
  await sleep(1500);
  check(processes().length === 0, "and nothing is left", processes().map((p) => p.Name).join());
  // The stand-in may end while it answers, because the engine does not wait for the answer.
  check(/\nnull\s*(disconnected)?\s*$/.test(received), "and Discord was told to clear", JSON.stringify(received.slice(-60)));
  if (existsSync(join(bin, "portable.txt"))) check(existsSync(join(data, "settings.json")), "the data folder that was asked for wins over the portable one");
} catch (e) {
  check(false, e.message.slice(0, 600));
  await page?.screenshot({ path: join(root, "target/packaged/failed.png") }).catch(() => {});
  execFileSync(join(bin, "presence-engine.exe"), ["--quit"], { env });
}
if (process.env.SHOW) console.log(received);
mock.kill();
process.exit(bad ? 1 : 0);
