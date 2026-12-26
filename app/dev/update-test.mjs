// Tries updates from the window: looking, refusing, downloading, handing over: node dev/update-test.mjs
//
// The key is made for this run and thrown away. The "installer" is a tiny program that only writes
// down how it was started, so every attempt has to end with the old version coming back. Real
// packages are used by bench/upgrade. Needs app/dist (pnpm build). Windows only.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const work = join(root, "target/update-test");
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "data"), { recursive: true });
const tauri = (...args) => execFileSync(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", ...args], { cwd: join(root, "app"), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const key = join(work, "throwaway.key");
tauri("signer", "generate", "--ci", "-w", key, "-p", "test");
const mark = join(work, "installer-was-here.txt");
writeFileSync(join(work, "fake.rs"), `fn main() { let a: Vec<String> = std::env::args().skip(1).collect(); std::fs::write(std::env::var("PS_MARK").unwrap(), a.join(" ")).unwrap(); }`);
const sign = (name, version) => {
  const file = join(work, name);
  tauri("signer", "sign", "-f", key, "-p", "test", "--app-version", version, file);
  return { bytes: readFileSync(file), signature: readFileSync(`${file}.sig`, "utf8") };
};
execFileSync("rustc", ["-O", "-o", join(work, "new.exe"), join(work, "fake.rs")]);
writeFileSync(join(work, "old.exe"), readFileSync(join(work, "new.exe")));
const good = sign("new.exe", "0.2.0");
const old = sign("old.exe", "0.0.9");
// Starts like a program and then makes no sense.
writeFileSync(join(work, "broken.exe"), Buffer.concat([good.bytes.subarray(0, 0x40), Buffer.alloc(4096, 1)]));
const broken = sign("broken.exe", "0.2.0");

// What the server answers. Each case changes it.
let offer = null;
const port = 5480;
const server = createServer((q, a) => {
  if (q.url.endsWith(".json")) {
    if (offer === "down") return a.writeHead(500).end();
    if (!offer) return a.end(JSON.stringify({ version: "0.0.0", notes: "", platforms: {} }));
    a.writeHead(200, { "content-type": "application/json" });
    return a.end(JSON.stringify({ version: offer.version, notes: "Faster start.", pub_date: "2026-12-25T00:00:00Z", platforms: { "windows-x86_64": { signature: offer.signature, url: `http://127.0.0.1:${port}/setup.exe` } } }));
  }
  a.writeHead(200, { "content-length": offer.bytes.length }).end(offer.bytes);
}).listen(port, "127.0.0.1");

const buildEnv = { ...process.env, PRESENCE_STUDIO_UPDATE_FEED: `http://127.0.0.1:${port}/{channel}.json`, PRESENCE_STUDIO_UPDATE_KEY: readFileSync(`${key}.pub`, "utf8").trim(), CARGO_TARGET_DIR: join(work, "../check") };
// Only a debug build accepts an address without https.
execFileSync("cargo", ["build", "-q", "-p", "presence-studio", "-p", "presence-engine", "-p", "presence-bridge", "--features", "tauri/custom-protocol"], { cwd: root, env: buildEnv, stdio: "inherit" });
const bin = join(work, "app");
mkdirSync(bin);
for (const name of ["engine", "bridge", "studio"]) copyFileSync(join(work, `../check/debug/presence-${name}.exe`), join(bin, `presence-${name}.exe`));
const debug = 9660;
const env = { ...process.env, PS_MARK: mark, PRESENCE_STUDIO_DIR: join(work, "data"), PRESENCE_STUDIO_DISCORD: "none", WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debug}` };

spawn(join(bin, "presence-studio.exe"), [], { env, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;
async function attach() {
  browser = undefined;
  for (let i = 0; i < 300 && !browser; i++) {
    await sleep(100);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${debug}`).catch(() => undefined);
  }
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(10000);
  return page;
}
let bad = 0;
const check = (ok, what, detail = "") => {
  console.log(ok ? "ok   " : "FAIL ", what, detail);
  if (!ok) bad++;
};
const engineRuns = () => existsSync(join(work, "data/endpoint"));
try {
  let page = await attach();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.locator("header").getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Updates", exact: true }).click();
  const look = () => page.getByRole("button", { name: "Check for updates", exact: true }).click();
  const says = (text) => page.getByText(text).first().waitFor().then(() => true, () => false);

  await look();
  check(await says("You’re up to date."), "no newer version");
  offer = "down";
  await look();
  check(await says(/Couldn’t check for updates/), "server is down");

  const refused = async (what, o, button) => {
    offer = o;
    if (button === "Update now") await look();
    await page.getByRole("button", { name: button }).click();
    // The message of the time before goes away first.
    await page.waitForTimeout(500);
    check((await says("The update failed. Nothing changed.")) && !existsSync(mark) && engineRuns(), `refused: ${what}`);
  };
  const changed = Buffer.from(good.bytes);
  changed[changed.length - 1] ^= 1;
  await refused("changed after signing", { version: "0.2.0", ...good, bytes: changed }, "Update now");
  await refused("an old version under a new number", { version: "0.2.0", ...old }, "Try again");
  check(await says("Faster start."), "the notes of the new version are shown");

  /** The window closes, the updater works, and the window comes back with the old version. */
  const comesBack = async (what, button) => {
    const id = () => execFileSync("powershell", ["-NoProfile", "-Command", `@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${work}*' }).Name -join ','`], { encoding: "utf8" }).trim();
    await page.getByRole("button", { name: button, exact: true }).click();
    await page.waitForEvent("close", { timeout: 20000 });
    page = await attach();
    check(await says("Couldn’t install 0.2.0. Your previous version is back and nothing was lost."), `${what}: the old version comes back`);
    check(!existsSync(join(work, "data/update/plan.json")), "and nothing is left to do");
    const names = id().split(",").sort().join();
    check(names === "presence-engine.exe,presence-studio.exe", "and one engine and one window run", names);
  };
  offer = { version: "0.2.0", ...broken };
  await comesBack("an installer that Windows cannot run", "Try again");
  check(!existsSync(mark), "and it did not run");
  offer = { version: "0.2.0", ...good };
  // The new engine knows nothing yet.
  await page.locator("header").getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Updates", exact: true }).click();
  await look();
  await comesBack("an installer that changes nothing", "Update now");
  check(existsSync(mark), `it was started with: ${existsSync(mark) && readFileSync(mark, "utf8")}`);
} catch (e) {
  check(false, e.message.slice(0, 500));
  await browser?.contexts()[0].pages()[0]?.screenshot({ path: join(work, "failed.png") }).catch(() => {});
}
execFileSync(join(bin, "presence-engine.exe"), ["--quit"], { env });
server.close();
rmSync(key, { force: true });
process.exit(bad ? 1 : 0);
