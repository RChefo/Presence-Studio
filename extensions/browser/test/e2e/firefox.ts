/**
 * Runs the Firefox build in a separate, invisible Firefox, against the real bridge and engine.
 *
 * Only for Linux: there, Firefox finds the bridge below the home folder, which can be a
 * temporary one. On Windows it would need the user's registry. FIREFOX names the browser.
 * The popup runs in a tab, because WebDriver BiDi cannot open the real one.
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import product from "../../../product.json" with { type: "json" };
import { Engine, program, until } from "../../../testing/engine.ts";
import { buildTo, manifests } from "../../build.mjs";

assert.equal(process.platform, "linux", "see the comment at the top");
const step = (name: string) => console.log(`- ${name}`);
const home = mkdtempSync(join(tmpdir(), "ps-firefox-"));
const uuid = "0b7c1f0e-3c55-4a51-9d1e-5b0a5d3f1c11";
const site = "127.0.0.1";

const engine = new Engine();
const env = { ...process.env, HOME: home, PRESENCE_STUDIO_DIR: engine.dir };
// Where the profile folder of an existing user is, so Firefox looks for the bridge there.
mkdirSync(join(home, ".mozilla"));
execFileSync(program("bridge"), ["--register", "firefox", "--root", home], { env });

const extension = join(home, "extension");
await buildTo(extension, { ...manifests.firefox, host_permissions: [`*://${site}/*`] });

const server = createServer((_, response) => {
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(`<title>A post | Example Blog</title><meta property="og:site_name" content="Example Blog"><h1>Page</h1>`);
});
await new Promise<void>((done) => server.listen(0, site, done));
const address = `http://${site}:${(server.address() as AddressInfo).port}`;

const profile = join(home, "profile");
mkdirSync(profile);
const prefs = {
  "extensions.webextensions.uuids": JSON.stringify({ [product.firefoxId]: uuid }),
  "datareporting.policy.dataSubmissionEnabled": false,
  "browser.shell.checkDefaultBrowser": false,
};
writeFileSync(join(profile, "user.js"), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(""));

const firefox = spawn(process.env.FIREFOX ?? "firefox", ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port=0"], {
  // Needed to open pages of the extension.
  env: { ...env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
  stdio: ["ignore", "ignore", "pipe"],
});
let output = "";
firefox.stderr.on("data", (d: Buffer) => (output += d));

const waiting = new Map<number, (answer: any) => void>();
let id = 0;
let socket: WebSocket;
async function call(method: string, params: object = {}): Promise<any> {
  const key = ++id;
  const answer = await new Promise<any>((done) => {
    waiting.set(key, done);
    socket.send(JSON.stringify({ id: key, method, params }));
  });
  if (answer.type === "error") throw new Error(`${method}: ${answer.error}: ${answer.message}`);
  return answer.result;
}
async function open(url: string): Promise<string> {
  const { context } = await call("browsingContext.create", { type: "tab" });
  await call("browsingContext.navigate", { context, url, wait: "complete" });
  return context;
}
/** Navigating there is not allowed from outside, so the browser's own window opens the tab. */
async function openExtensionPage(name: string): Promise<string> {
  const url = `moz-extension://${uuid}/${name}`;
  const { contexts } = await call("browsingContext.getTree", { "moz:scope": "chrome" });
  await run(contexts[0].context, `gBrowser.selectedTab = gBrowser.addTrustedTab("${url}"); ""`);
  return until(name, async () => {
    const tree = await call("browsingContext.getTree");
    return tree.contexts.find((c: { url: string }) => c.url === url)?.context as string | undefined;
  });
}
async function run(context: string, expression: string): Promise<any> {
  const { result, exceptionDetails } = await call("script.evaluate", { expression, target: { context }, awaitPromise: true, userActivation: true });
  if (exceptionDetails) throw new Error(exceptionDetails.text);
  return result.value;
}

try {
  const [, bidi] = await until("Firefox", () => /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(output), 60_000);
  socket = new WebSocket(`${bidi}/session`);
  await new Promise((done, fail) => ([socket.onopen, socket.onerror] = [done, fail]));
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data as string);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  };
  const { capabilities } = await call("session.new", { capabilities: {} });
  console.log(`  Firefox ${capabilities.browserVersion}`);
  const installed = await call("webExtension.install", { extensionData: { type: "path", path: extension } });
  assert.equal(installed.extension, product.firefoxId);

  step("the popup explains that the application is not running");
  const popup = await openExtensionPage("popup.html");
  const says = (what: string, text: string) =>
    until(`${what}: ${text}`, async () => (await run(popup, `document.getElementById("${what}").innerText`)).includes(text));
  await says("status-title", "App not running");

  step("connects by itself when the application starts");
  await engine.start();
  await engine.change((s) => {
    s.integrations.browser = true;
    s.allowed = ["website", "page"];
    s.integrations.sites = { [site]: true };
  });
  await says("status-title", "Connected");
  assert.equal((await engine.state()).sources[0].name, "Firefox");

  step("reports a site that was switched on, and nothing before");
  const page = await open(address);
  assert.equal((await engine.state()).values.website, undefined);
  // The page in front is the popup itself here, so its switch cannot be used.
  await run(
    popup,
    `port = browser.runtime.connect({ name: "popup" });
     port.onMessage.addListener((m) => (told = m));
     port.postMessage({ type: "site", site: "${site}", on: true }); ""`,
  );
  await call("browsingContext.activate", { context: page });
  await engine.expect("the page", { website: "Example Blog", page: "A post" });
  await run(page, `document.title = "Another post | Example Blog"; ""`);
  await engine.expect("the new title", { page: "Another post" });
  await until("the popup", async () => (await run(popup, "told.sent?.vars.page")) === "Another post");

  step("reports without the popup, and after a restart of the application");
  await call("browsingContext.close", { context: popup });
  await engine.stop();
  await engine.start();
  await engine.expect("the page from the new engine", { page: "Another post" });

  step("ends with the page, and the bridge ends with the browser");
  await call("browsingContext.close", { context: page });
  await engine.expect("nothing", { website: undefined });
  await call("browser.close").catch(() => {});
  await until("the bridge", async () => (await engine.state()).sources.length === 0);
  console.log("passed");
} finally {
  firefox.kill();
  server.close();
  await engine.dispose();
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
