import { type Page, test as base, expect } from "@playwright/test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { address, data, discordBase, root } from "../playwright.config";

const exe = process.platform === "win32" ? ".exe" : "";
/** The same program as the dev server starts. */
const program = resolve(root, process.env.PS_ENGINE ?? `target/debug/presence-engine${exe}`);

/** A stand-in Discord. It proves what we send, never what the real client does with it. */
export class Discord {
  lines: string[] = [];
  private child?: ChildProcess;
  constructor(readonly path: string) {}
  start() {
    const child = spawn(join(root, `target/debug/examples/mock${exe}`), [this.path], { stdio: ["ignore", "pipe", "ignore"] });
    this.child = child;
    // It panics if the engine hangs up before the answer to its last frame. The tests need a Discord that stays.
    child.once("exit", () => this.child === child && this.start());
    let rest = "";
    child.stdout!.setEncoding("utf8").on("data", (d: string) => {
      const parts = (rest + d).split("\n");
      rest = parts.pop()!;
      this.lines.push(...parts.map((p) => p.trim()));
    });
  }
  async stop() {
    const child = this.child;
    this.child = undefined;
    if (!child || child.exitCode !== null) return;
    await new Promise((done) => (child.once("exit", done), child.kill()));
  }
  /** The newest activity that was received. `null` is an empty profile, `undefined` none yet. */
  get activity() {
    const line = this.lines.findLast((l) => l === "null" || l.startsWith("{"));
    return line === undefined ? undefined : JSON.parse(line);
  }
}

type Studio = { call: (method: string, params?: object) => Promise<any>; get: () => any; set: (x: object) => void; go: (page: string) => void };
declare global {
  interface Window {
    studio: Studio;
  }
}

export const call = (page: Page, method: string, params?: object) =>
  page.evaluate(([m, p]) => window.studio.call(m, p), [method, params] as [string, object | undefined]);

export const activity = {
  appId: "", kind: "playing", name: "", details: "", detailsUrl: "", state: "", stateUrl: "", display: "name",
  large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [], timer: { type: "none" }, party: null,
};
export const profile = (name: string, a: object = {}, more: object = {}) => ({
  id: "", name, icon: "custom", color: "teal", category: "", favorite: false, shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0,
  activity: { ...activity, name, ...a }, ...more,
});

export async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => window.studio?.get().status === "ready");
  // Until the page is drawn, it does not listen to keys.
  await page.locator("main > *").first().waitFor({ state: "attached" });
}

export const test = base.extend<{ discord: Discord; empty: Page; studio: Page }, { server: { url: string; discord: Discord } }>({
  server: [
    async ({}, use, info) => {
      const name = `w${info.parallelIndex}`;
      const dir = join(data, name);
      const engine = (...args: string[]) => spawnSync(program, args, { env: { ...process.env, PRESENCE_STUDIO_DIR: dir } });
      // One may be left from a run that was interrupted.
      mkdirSync(dir, { recursive: true });
      engine("--quit");
      const discord = new Discord(`${discordBase}-${name}`);
      discord.start();
      await use({ url: `${address}?engine=${name}`, discord });
      engine("--quit");
      await discord.stop();
    },
    { scope: "worker", timeout: 40_000 },
  ],
  discord: ({ server }, use) => use(server.discord),
  /** The interface as after an installation. */
  empty: async ({ page, server }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/404|has to be an address|not json at all|JSON Parse error|refused by the test/.test(m.text()) && problems.push(m.text()));
    await open(page, server.url);
    await call(page, "erase");
    await page.evaluate(() => localStorage.clear());
    await open(page, server.url);
    await use(page);
    expect(problems).toEqual([]);
  },
  /** The interface with an application ID and two profiles. */
  studio: async ({ empty: page, server, discord }, use) => {
    // A new application ID each time, because the engine allows two handshakes a minute for each.
    const { settings } = await call(page, "load");
    await call(page, "setSettings", { settings: { ...settings, onboarded: true, appId: `1${String(Date.now()).padStart(13, "0")}${String(Math.random()).slice(2, 6).padEnd(4, "0")}` } });
    await call(page, "saveProfile", { profile: profile("First", { details: "One" }) });
    await call(page, "saveProfile", { profile: profile("Second", { details: "Two" }) });
    discord.lines.length = 0;
    await open(page, server.url);
    await expect.poll(() => page.evaluate(() => window.studio.get().state.connection.type)).toBe("connected");
    await use(page);
  },
});
export { expect };
