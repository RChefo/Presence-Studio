/** The connection to the engine. The protocol is described in `docs/PROTOCOL.md`. */

import { existsSync, watch, type FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import { connect, type Socket } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import product from "../../product.json" with { type: "json" };
import type { Report } from "./report.ts";

export type LinkState = "offline" | "refused" | "connected";

export interface Policy {
  enabled: boolean;
  vars: ReadonlySet<string>;
}

const PROTOCOL = 1;
const NOTHING: Policy = { enabled: false, vars: new Set() };
const FIRST_PAUSE_MS = 1000;
const LONGEST_PAUSE_MS = 60_000;
/** The engine only ever sends short lines. */
const MAX_LINE = 1024 * 1024;

export function dataDir(env = process.env, platform: string = process.platform): string {
  if (env.PRESENCE_STUDIO_DIR) return env.PRESENCE_STUDIO_DIR;
  if (platform === "win32") return join(env.LOCALAPPDATA || tmpdir(), product.identifier);
  const home = env.HOME || homedir();
  if (platform === "darwin") return join(home, "Library/Application Support", product.name);
  return join(env.XDG_DATA_HOME || join(home, ".local/share"), product.slug);
}

/** Only local addresses, so a changed file can never send anything to another computer. */
export function isLocalAddress(address: string, platform: string = process.platform): boolean {
  return platform === "win32" ? /^\\\\\.\\pipe\\[^\\/]+$/.test(address) : address.startsWith("/");
}

export function parsePolicy(line: string): Policy | undefined {
  try {
    const v = JSON.parse(line) as { event?: unknown; enabled?: unknown; vars?: unknown };
    if (v.event !== "policy") return undefined;
    const vars = Array.isArray(v.vars) ? v.vars.filter((x) => typeof x === "string") : [];
    return { enabled: v.enabled === true, vars: new Set(vars) };
  } catch {
    return undefined;
  }
}

/** Stays connected while the engine runs, and sleeps while it does not. Never starts it. */
export class Link {
  state: LinkState = "offline";
  policy = NOTHING;
  private socket: Socket | undefined;
  private watcher: FSWatcher | undefined;
  private timer: NodeJS.Timeout | undefined;
  private pause = FIRST_PAUSE_MS;
  private running = false;
  private readonly dir: string;
  private readonly name: string;
  private readonly changed: () => void;

  constructor(dir: string, name: string, changed: () => void) {
    this.dir = dir;
    this.name = name;
    this.changed = changed;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.pause = FIRST_PAUSE_MS;
    void this.attempt();
  }

  /** Closing the connection withdraws everything that was reported. */
  stop(): void {
    this.running = false;
    clearTimeout(this.timer);
    this.unwatch();
    this.socket?.destroy();
    this.socket = undefined;
    this.update("offline", NOTHING);
  }

  send(report: Report): void {
    this.socket?.write(`${JSON.stringify(report)}\n`);
  }

  private update(state: LinkState, policy: Policy): void {
    this.state = state;
    this.policy = policy;
    this.changed();
  }

  private async attempt(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.running || this.socket) return;
    // Watching starts before looking, so a file written in between is not missed.
    this.watchDir();
    const address = await readFile(join(this.dir, "endpoint"), "utf8").then((s) => s.trim(), () => "");
    if (!this.running || this.socket) return;
    if (isLocalAddress(address)) this.open(address);
    else this.rest();
  }

  private open(address: string): void {
    const socket = connect({ path: address });
    this.socket = socket;
    let [text, connected, welcome] = ["", false, false];
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      connected = true;
      socket.write(`${JSON.stringify({ protocol: PROTOCOL, role: "editor", name: this.name })}\n`);
    });
    socket.on("data", (chunk: string) => {
      const lines = (text + chunk).split("\n");
      text = lines.pop() ?? "";
      if (text.length > MAX_LINE) socket.destroy();
      for (const line of lines) {
        // The engine let go of this connection. Closing it starts a new one.
        if (line === '{"event":"reconnect"}') socket.destroy();
        const policy = parsePolicy(line);
        if (!policy || this.socket !== socket) continue;
        welcome = true;
        this.pause = FIRST_PAUSE_MS;
        this.unwatch();
        this.update("connected", policy);
      }
    });
    // `close` always follows and does the work.
    socket.on("error", () => {});
    socket.on("close", () => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      // The engine answers a hello it accepts. Hanging up instead means it did not.
      this.update(connected && !welcome ? "refused" : "offline", NOTHING);
      this.watchDir();
      this.rest();
    });
  }

  /** With a file to wait for, only the watcher is needed. Everything else is tried again. */
  private rest(): void {
    clearTimeout(this.timer);
    if (this.watcher && !existsSync(join(this.dir, "endpoint"))) return;
    this.timer = setTimeout(() => void this.attempt(), this.pause);
    this.pause = Math.min(this.pause * 2, LONGEST_PAUSE_MS);
  }

  private watchDir(): void {
    if (this.watcher) return;
    try {
      const watcher = watch(this.dir, { persistent: false }, (_, file) => {
        if (this.socket || (file && file !== "endpoint")) return;
        // The file may still be empty for a moment.
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.attempt(), 50);
      });
      watcher.on("error", () => {
        this.unwatch();
        this.rest();
      });
      this.watcher = watcher;
    } catch {
      // The directory does not exist before the first start of the application.
    }
  }

  private unwatch(): void {
    this.watcher?.close();
    this.watcher = undefined;
  }
}
