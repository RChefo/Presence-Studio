// Opens the packaged window with its own data folder and a stand-in for Discord, and drives it from
// outside. Nothing of yours is read or changed. Windows only, because only WebView2 can be driven.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "../..");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Several windows run side by side. With the same port, two of them would be the same window for a test. */
const freePort = () =>
  new Promise((yes, no) => {
    const s = createServer().once("error", no).listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => yes(port));
    });
  });

/** `discord: false` leaves the stand-in out, as if Discord was closed. `"real"` takes the client that runs here. */
export async function open({ bin = join(root, "target/dist"), discord = true, user = "tester" } = {}) {
  mkdirSync(join(root, "target/packaged"), { recursive: true });
  const data = mkdtempSync(join(root, "target/packaged/data-"));
  const pipe = `\\\\.\\pipe\\ps-packaged-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const port = await freePort();
  const env = { ...process.env, PRESENCE_STUDIO_DIR: data, PRESENCE_STUDIO_DISCORD: pipe, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` };
  if (discord === "real") delete env.PRESENCE_STUDIO_DISCORD;
  const mock = discord === true && spawn(join(root, "target/debug/examples/mock.exe"), [pipe, user], { stdio: "ignore" });
  const app = spawn(join(bin, "presence-studio.exe"), [], { env, stdio: "ignore" });
  const ended = new Promise((r) => app.once("exit", r));
  let socket;

  async function close() {
    socket?.destroy();
    try {
      execFileSync(join(bin, "presence-engine.exe"), ["--quit"], { env });
    } catch {
      // It had not started.
    }
    await Promise.race([ended, sleep(4000)]);
    app.kill();
    mock && mock.kill();
    await sleep(500);
    try {
      rmSync(data, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    } catch (e) {
      // WebView2 can hold its files a little longer. The folder is under target/.
      console.warn(`left behind: ${data} (${e.code})`);
    }
  }

  try {
    let browser;
    for (let i = 0; i < 300 && !browser; i++) browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => sleep(100));
    if (!browser) throw new Error("the window did not open");
    const page = browser.contexts()[0].pages()[0];
    page.setDefaultTimeout(15_000);
    await page.locator("button").first().waitFor({ timeout: 45_000 });

    // The same connection as the page uses.
    socket = connect(readFileSync(join(data, "endpoint"), "utf8").trim());
    const waiting = new Map();
    let id = 0;
    let rest = "";
    socket.on("data", (d) => {
      const lines = (rest + d).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        const m = JSON.parse(line);
        waiting.get(m.id)?.(m);
        waiting.delete(m.id);
      }
    });
    socket.write(`${JSON.stringify({ protocol: 1, role: "interface", name: "Pictures" })}\n`);
    const call = (method, params) =>
      new Promise((done, failed) => {
        waiting.set(++id, (m) => (m.error ? failed(new Error(`${method}: ${m.error.message}`)) : done(m.ok)));
        socket.write(`${JSON.stringify({ id, method, ...(params && { params }) })}\n`);
      });
    /** Changes settings and keeps the others. */
    const settings = async (change) => {
      const { settings: s } = await call("load");
      await call("setSettings", { settings: { ...s, ...change(s) } });
    };
    const cdp = await page.context().newCDPSession(page);
    const size = (width, height, scale = 1) => cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
    return { page, cdp, call, settings, size, close, pid: app.pid };
  } catch (e) {
    await close();
    throw e;
  }
}
