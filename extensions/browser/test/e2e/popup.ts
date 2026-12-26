/**
 * The real popup. Playwright does not see it, so this speaks the DevTools protocol directly.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { until } from "../../../testing/engine.ts";

const KEYS: Record<string, { code: string; key: string; windowsVirtualKeyCode: number; text?: string }> = {
  Tab: { code: "Tab", key: "Tab", windowsVirtualKeyCode: 9 },
  Space: { code: "Space", key: " ", windowsVirtualKeyCode: 32, text: " " },
};

export class Popup {
  readonly errors: string[] = [];
  private readonly socket: WebSocket;
  private id = 0;
  private readonly waiting = new Map<number, (answer: any) => void>();

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.onmessage = ({ data }) => {
      const m = JSON.parse(data as string);
      if (m.method === "Runtime.exceptionThrown") this.errors.push(m.params.exceptionDetails.exception?.description ?? "exception");
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") this.errors.push(JSON.stringify(m.params.args));
      this.waiting.get(m.id)?.(m);
      this.waiting.delete(m.id);
    };
    socket.onclose = () => this.waiting.forEach((done) => done({}));
  }

  static async open(profile: string, trigger: () => Promise<unknown>): Promise<Popup> {
    const port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0];
    await trigger();
    const target = await until("the popup", async () => {
      const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { url: string; webSocketDebuggerUrl: string }[];
      return list.find((t) => t.url.endsWith("/popup.html"));
    });
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((done, fail) => ([socket.onopen, socket.onerror] = [done, fail]));
    const popup = new Popup(socket);
    await popup.call("Runtime.enable");
    await until("the first status", () => popup.text("status-title"));
    return popup;
  }

  async call(method: string, params: object = {}): Promise<any> {
    const id = ++this.id;
    const answer = await new Promise<any>((done) => {
      this.waiting.set(id, done);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
    if (answer.error) throw new Error(`${method}: ${answer.error.message}`);
    return answer.result;
  }

  async evaluate(expression: string): Promise<any> {
    const { result } = await this.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    return result.value;
  }

  text(id: string): Promise<string> {
    return this.evaluate(`document.getElementById("${id}")?.innerText`);
  }

  says(id: string, want: string | RegExp): Promise<unknown> {
    return until(`${id}: ${want}`, async () => {
      const text = await this.text(id);
      return typeof want === "string" ? text === want : want.test(text);
    });
  }

  isOn(id: string): Promise<boolean> {
    return this.evaluate(`document.getElementById("${id}").checked`);
  }

  async press(key: "Tab" | "Space"): Promise<void> {
    await this.call("Input.dispatchKeyEvent", { type: "keyDown", ...KEYS[key] });
    await this.call("Input.dispatchKeyEvent", { type: "keyUp", ...KEYS[key], text: undefined });
  }

  async click(id: string): Promise<void> {
    const at = await this.evaluate(
      `(() => { const r = document.getElementById("${id}").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
    );
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    }
  }

  async picture(file: string, scheme: "light" | "dark"): Promise<void> {
    await this.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    writeFileSync(file, Buffer.from((await this.call("Page.captureScreenshot")).data, "base64"));
  }

  async close(): Promise<void> {
    void this.evaluate("window.close()").catch(() => {});
    await until("the popup to close", () => this.socket.readyState === WebSocket.CLOSED);
  }
}
