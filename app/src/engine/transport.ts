import { Channel, invoke, isTauri } from "@tauri-apps/api/core";

/** One line-based connection to the engine. */
export interface Transport {
  /** Resolves when connected, with the page this window was asked to open. */
  connect(onLine: (line: string) => void, onEnd: () => void): Promise<string | null>;
  send(line: string): Promise<void>;
}

const desktop: Transport = {
  connect(onLine, onEnd) {
    const lines = new Channel<string>();
    lines.onmessage = (line) => (line ? onLine(line) : onEnd());
    return invoke<string | null>("connect", { lines });
  },
  send: (line) => invoke("send", { line }),
};

/** See `dev/engine-bridge.ts`. */
const browser: Transport = {
  connect(onLine, onEnd) {
    const hot = import.meta.hot;
    if (!hot) return Promise.reject(new Error("open Presence Studio as an app"));
    return new Promise((done, fail) => {
      hot.on("engine:line", (line: string) => (line ? onLine(line) : onEnd()));
      hot.on("engine:ready", () => done(new URLSearchParams(location.search).get("page")));
      hot.on("engine:failed", (message: string) => fail(new Error(message)));
      hot.send("engine:connect", new URLSearchParams(location.search).get("engine"));
    });
  },
  async send(line) {
    import.meta.hot?.send("engine:send", line);
  },
};

export const inApp = isTauri();
export const transport = inApp ? desktop : browser;
