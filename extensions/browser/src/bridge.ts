/** The connection to the engine, through the small program `presence-bridge`. */

import product from "../../product.json" with { type: "json" };
import { NO_POLICY, type LinkState, type Policy, type Report } from "./protocol.ts";

/** The part of a native messaging port that is used here. */
export interface NativePort {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(f: (message: any) => void): void };
  onDisconnect: { addListener(f: (port: any) => void): void };
}

/** Browsers explain a failed start only in words. */
export function reasonOf(error: string | undefined): LinkState {
  if (/not found|no such native/i.test(error ?? "")) return "missing";
  if (/forbidden|permission/i.test(error ?? "")) return "forbidden";
  return "failed";
}

const strings = (list: unknown) => (Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);

export class Bridge {
  state: LinkState = "idle";
  policy: Policy = NO_POLICY;
  private port: NativePort | undefined;
  private readonly connect: (host: string) => NativePort;
  private readonly lastError: (port: any) => string | undefined;
  private readonly changed: () => void;

  constructor(connect: (host: string) => NativePort, lastError: (port: any) => string | undefined, changed: () => void) {
    this.connect = connect;
    this.lastError = lastError;
    this.changed = changed;
  }

  get isOpen(): boolean {
    return this.port !== undefined;
  }

  open(browserName: string): void {
    if (this.port) return;
    let port: NativePort;
    try {
      port = this.connect(product.nativeHost);
    } catch (e) {
      return this.update(reasonOf(String(e)), NO_POLICY);
    }
    this.port = port;
    this.update("connecting", NO_POLICY);
    port.onMessage.addListener((m) => this.port === port && this.receive(m));
    port.onDisconnect.addListener((p) => {
      // Reading the error also tells the browser that it was handled.
      const error = this.lastError(p);
      if (this.port !== port) return;
      this.port = undefined;
      this.update(reasonOf(error), NO_POLICY);
    });
    port.postMessage({ name: browserName });
  }

  /** The bridge ends with its port, and the engine forgets everything this browser reported. */
  close(): void {
    const port = this.port;
    if (!port && this.state === "idle") return;
    this.port = undefined;
    port?.disconnect();
    this.update("idle", NO_POLICY);
  }

  send(report: Report): void {
    this.port?.postMessage(report);
  }

  private receive(m: { event?: unknown; state?: unknown; enabled?: unknown; vars?: unknown; sites?: unknown; sitesOff?: unknown } | null): void {
    if (m?.event === "policy") {
      this.update("connected", { enabled: m.enabled === true, vars: strings(m.vars), sites: strings(m.sites), sitesOff: strings(m.sitesOff) });
    } else if (m?.event === "engine" && (m.state === "offline" || m.state === "refused")) {
      this.update(m.state, NO_POLICY);
    }
    // `connected` is followed by a policy at once.
  }

  private update(state: LinkState, policy: Policy): void {
    this.state = state;
    this.policy = policy;
    this.changed();
  }
}
