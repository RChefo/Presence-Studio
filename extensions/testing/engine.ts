/**
 * Starts a real engine for end-to-end tests, away from everything the user has: its own data
 * directory, no window, and no Discord.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

type Json = Record<string, any>;

export const root = fileURLToPath(new URL("../../", import.meta.url));
const exe = process.platform === "win32" ? ".exe" : "";

/** A finished program: `PRESENCE_ENGINE`, `PRESENCE_BRIDGE`, or the usual build folders. */
export function program(name: "engine" | "bridge"): string {
  const named = process.env[`PRESENCE_${name.toUpperCase()}`];
  const places = [named, ...["target/debug", "target/bridge/debug"].map((d) => join(root, d, `presence-${name}${exe}`))];
  const found = places.find((p) => p && existsSync(p));
  assert.ok(found, `build presence-${name} first, or set PRESENCE_${name.toUpperCase()}`);
  return found;
}

type Found<T> = Exclude<T, false | "" | 0 | null | undefined>;

export async function until<T>(what: string, look: () => T | Promise<T>, patience = 15_000): Promise<Found<T>> {
  const end = Date.now() + patience;
  for (;;) {
    const found = await look();
    if (found) return found as Found<T>;
    assert.ok(Date.now() < end, `timed out: ${what}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

export class Engine {
  readonly dir: string;
  private child: ReturnType<typeof spawn> | undefined;
  private socket: Socket | undefined;
  private id = 0;
  private readonly waiting = new Map<number, (answer: Json) => void>();

  constructor(dir = mkdtempSync(join(tmpdir(), "ps-e2e-"))) {
    this.dir = dir;
  }

  async start(): Promise<void> {
    this.child = spawn(program("engine"), ["--background"], {
      env: { ...process.env, PRESENCE_STUDIO_DIR: this.dir, PRESENCE_STUDIO_DISCORD: "none" },
      stdio: "ignore",
    });
    const file = join(this.dir, "endpoint");
    const address = await until("the engine", () => existsSync(file) && readFileSync(file, "utf8"));
    const socket = connect({ path: address });
    this.socket = socket;
    socket.on("error", () => {});
    socket.write(`${JSON.stringify({ protocol: 1, role: "interface", name: "Test" })}\n`);
    let text = "";
    socket.setEncoding("utf8").on("data", (chunk) => {
      const lines = (text + chunk).split("\n");
      text = lines.pop() ?? "";
      for (const line of lines) {
        const v = JSON.parse(line) as Json;
        this.waiting.get(v.id)?.(v);
        this.waiting.delete(v.id);
      }
    });
  }

  async call(method: string, params: unknown = null): Promise<any> {
    const id = ++this.id;
    const answer = await new Promise<Json>((done) => {
      this.waiting.set(id, done);
      this.socket?.write(`${JSON.stringify({ id, method, params })}\n`);
    });
    assert.equal(answer.error, undefined, `${method}: ${JSON.stringify(answer.error)}`);
    return answer.ok;
  }

  async state(): Promise<Json> {
    return (await this.call("load")).state;
  }

  async change(edit: (settings: Json) => void): Promise<void> {
    const { settings } = await this.call("load");
    edit(settings);
    await this.call("setSettings", { settings });
  }

  /** Wait until the engine holds these values. `undefined` means absent. */
  async expect(what: string, want: Record<string, string | undefined>): Promise<Json> {
    let last: Json = {};
    try {
      return await until(what, async () => {
        last = await this.state();
        return Object.entries(want).every(([k, v]) => last.values[k] === v) && last;
      });
    } catch (e) {
      throw new Error(`${what}: wanted ${JSON.stringify(want)}, got ${JSON.stringify(last.values)}`, { cause: e });
    }
  }

  async stop(): Promise<void> {
    this.socket?.destroy();
    const child = this.child;
    this.child = undefined;
    if (child && child.exitCode === null) {
      const gone = new Promise((done) => child.once("exit", done));
      child.kill();
      await gone;
    }
    rmSync(join(this.dir, "endpoint"), { force: true });
  }

  async dispose(): Promise<void> {
    await this.stop();
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
