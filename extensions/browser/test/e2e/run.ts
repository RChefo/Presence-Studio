/**
 * Runs the extension in a separate, invisible Chromium with an empty profile, against the real
 * bridge and the real engine. Pages are made up here; nothing is loaded from the internet.
 *
 * CHROMIUM names the browser. Set SHOTS to a folder to keep pictures of the popup.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Worker } from "playwright-core";
import product from "../../../product.json" with { type: "json" };
import { Engine, program, until } from "../../../testing/engine.ts";
import { buildTo, manifests } from "../../build.mjs";
import { Popup } from "./popup.ts";
import { shim, startRelay } from "./relay.ts";

const ID = "mgaengbkaaholmbllagcmdjkcbhfdfeg";
const useRegistry = process.platform === "win32";
const temp = mkdtempSync(join(tmpdir(), "ps-browser-"));
const step = (name: string) => console.log(`- ${name}`);

const engine = new Engine();
const env = { ...process.env, PRESENCE_STUDIO_DIR: engine.dir };
const relay = useRegistry ? await startRelay(program("bridge"), `chrome-extension://${ID}/`, env) : undefined;

// The prompt for a site cannot be answered in an invisible browser. The test build has these
// sites from the start, so the request is granted without one. Everything else is the same.
const hosts = ["github.com", "www.github.com", "www.youtube.com", "youtube.com", "blog.example", "www.blog.example", "127.0.0.1"];
const extension = join(temp, "extension");
await buildTo(
  extension,
  { ...manifests.chromium, key: product.devKey, host_permissions: hosts.map((h) => `*://${h}/*`) },
  relay ? { banner: { js: `if (!globalThis.document) ${shim(relay.address)}` } } : {},
);
// Chromium looks for hosts below its profile folder, which is where `--register` puts them.
const profile = join(temp, ".config", "chromium");
if (!relay) execFileSync(program("bridge"), ["--register", "chromium", "--root", temp], { env });

const browser = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROMIUM,
  headless: true,
  env: env as Record<string, string>,
  viewport: { width: 900, height: 600 },
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    "--autoplay-policy=no-user-gesture-required",
    "--mute-audio",
    // Keeps the made-up track out of the system's media controls, which the engine reads too.
    "--disable-features=HardwareMediaKeyHandling",
    "--remote-debugging-port=0",
    ...(process.platform === "linux" ? ["--no-sandbox"] : []),
  ],
});

function silence(seconds: number): Buffer {
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate * seconds, 0x80);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  for (const [value, at, size] of [[16, 16, 4], [1, 20, 2], [1, 22, 2], [rate, 24, 4], [rate, 28, 4], [1, 32, 2], [8, 34, 2]] as const) {
    wav.writeUIntLE(value, at, size);
  }
  wav.write("data", 36);
  wav.writeUInt32LE(rate * seconds, 40);
  return wav;
}

await browser.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
  const { hostname, pathname } = new URL(route.request().url());
  if (pathname.endsWith(".wav")) return route.fulfill({ contentType: "audio/wav", body: silence(180) });
  const titles: Record<string, string> = {
    "github.com": pathname === "/a/b" ? "GitHub - a/b: An example" : "Fix it · Pull Request #42 · a/b · GitHub",
    "www.youtube.com": "(3) Lecture 1 - YouTube",
    "blog.example": "A post | Example Blog",
  };
  const audio = hostname === "www.youtube.com" ? `<audio src="/a.wav" controls></audio>` : "";
  const name = hostname === "blog.example" ? `<meta property="og:site_name" content="Example Blog">` : "";
  return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<title>${titles[hostname] ?? "?"}</title>${name}<h1>Page</h1>${audio}` });
});

const errors: string[] = [];
let worker: Worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent("serviceworker"));
browser.on("serviceworker", (w) => (worker = w));
browser.on("console", (m) => m.type() === "error" && m.worker() && errors.push(m.text()));

/** The real popup, over the page in front. */
const openPopup = async () => {
  const popup = await Popup.open(profile, () => worker.evaluate(() => chrome.action.openPopup()));
  popup.errors.push = (...e) => errors.push(...e);
  return popup;
};

try {
  assert.equal(worker.url(), `chrome-extension://${ID}/background.js`, "the ID that the bridge knows");

  step("does nothing before a site is switched on");
  const github = browser.pages()[0] ?? (await browser.newPage());
  await github.goto("https://github.com/a/b/pull/42");
  assert.equal(relay?.running.size ?? 0, 0);

  step("the popup explains that the application is not running");
  let popup = await openPopup();
  await popup.says("status-title", "App not running");
  assert.equal(await popup.text("site-name"), "github.com");
  assert.equal(await popup.isOn("site-switch"), false);

  step("connects by itself when the application starts, and says that it is off there");
  await engine.start();
  await popup.says("status-title", "Off in the app");
  await engine.change((s) => {
    s.integrations.browser = true;
    // The policy names `track` without this, but the engine then drops the value.
    s.integrations.media = true;
    s.allowed = ["website", "page"];
  });
  await popup.says("status-title", "Connected");

  step("a site that is on here but not in the application is explained, and not sent");
  await popup.press("Tab");
  assert.equal(await popup.evaluate("document.activeElement?.id"), "site-switch");
  await popup.press("Space");
  await popup.says("site-note", /^On here, but not in the app.*github\.com/);
  assert.equal(await popup.text("sent-nothing"), "Nothing");
  assert.deepEqual((await engine.state()).values.website, undefined);

  step("a site that is on in both places is reported");
  await engine.change((s) => (s.integrations.sites = { "github.com": true, "youtube.com": true }));
  await engine.expect("the page", { website: "GitHub", page: "Pull request #42" });
  const { sources } = await engine.state();
  assert.deepEqual([sources.length, sources[0].kind, sources[0].active], [1, "browser", true]);
  console.log(`  the engine calls this browser "${sources[0].name}"`);
  await popup.says("sent", /github\.com[\s\S]*GitHub[\s\S]*Pull request #42/);
  await popup.close();

  step("follows navigation and title changes");
  await github.goto("https://github.com/a/b");
  await engine.expect("the repository", { page: "a/b: An example" });
  await github.evaluate(() => (document.title = "Issues · a/b · GitHub"));
  await engine.expect("the new title", { page: "Issues · a/b" });
  await github.goto("https://github.com/settings/profile");
  await engine.expect("only the website", { website: "GitHub", page: undefined });

  step("reads what the page says about its media");
  const youtube = await browser.newPage();
  await youtube.goto("https://www.youtube.com/watch?v=1");
  popup = await openPopup();
  assert.equal(await popup.text("site-name"), "youtube.com");
  await popup.click("site-switch");
  await popup.close();
  await engine.expect("the video", { website: "YouTube", page: "Lecture 1", track: undefined });
  await youtube.evaluate(async () => {
    const audio = document.querySelector("audio")!;
    audio.currentTime = 60;
    await audio.play();
    navigator.mediaSession.metadata = new MediaMetadata({ title: "Lecture 1", artist: "Teacher", album: "Algebra" });
  });
  await engine.expect("the track", { track: "Lecture 1", artist: "Teacher", album: "Algebra" });

  popup = await openPopup();
  await popup.says("sent", /Teacher[\s\S]*Playing/);
  if (process.env.SHOTS) {
    for (const scheme of ["light", "dark"] as const) await popup.picture(join(process.env.SHOTS, `popup-${scheme}.png`), scheme);
  }
  await popup.close();

  step("media goes on in a tab behind, but the reported page in front goes first");
  await github.bringToFront();
  await engine.expect("the page in front", { website: "GitHub", track: undefined });
  const other = await browser.newPage();
  await other.goto("https://blog.example/post");
  await engine.expect("the media behind", { website: "YouTube", track: "Lecture 1" });
  await youtube.evaluate(() => document.querySelector("audio")!.pause());
  await engine.expect("nothing", { website: undefined, track: undefined });

  step("a page that is not switched on is never read");
  assert.equal((await engine.state()).values.website, undefined);

  step("the pause withdraws everything");
  await github.bringToFront();
  await engine.expect("the page again", { website: "GitHub" });
  popup = await openPopup();
  await popup.click("pause");
  await popup.says("status-title", "Paused");
  await engine.expect("the pause", { website: undefined });
  await popup.close();
  await until("the end of the connection", async () => (await engine.state()).sources.length === 0);
  popup = await openPopup();
  await popup.click("pause");
  await popup.close();
  await engine.expect("the page after the pause", { website: "GitHub" });

  step("survives a restart of the application");
  await engine.stop();
  await engine.start();
  await engine.expect("the page from the new engine", { website: "GitHub" });

  step("survives the end of its background script");
  const devtools = await browser.newCDPSession(github);
  await devtools.send("ServiceWorker.enable");
  await devtools.send("ServiceWorker.stopAllWorkers");
  await until("the end of the reports", async () => (await engine.state()).sources.length === 0);
  // This page reports only its website, so the report stays the same.
  await github.evaluate(() => (document.title = "Another title"));
  await engine.expect("the page from the new script", { website: "GitHub" });

  step("switching a site off here ends its reports");
  popup = await openPopup();
  await popup.click("site-switch");
  await engine.expect("no site", { website: undefined });
  await popup.says("site-note", /^Off\./);
  await popup.close();

  assert.deepEqual(errors, [], "errors in the console");
  step("the bridge ends with the browser");
  await browser.close();
  await until("the bridge", async () => (await engine.state()).sources.length === 0);
  if (relay) await until("no bridge", () => relay.running.size === 0);
  console.log("passed");
} finally {
  await browser.close().catch(() => {});
  await relay?.close();
  await engine.dispose();
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
