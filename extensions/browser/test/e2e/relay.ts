/**
 * Starts the real `presence-bridge` for a browser that cannot be told where it is.
 *
 * On Windows, native messaging hosts are found only through the registry, in keys that the
 * user's own browsers read as well. A test must not write there. So on Windows the test build
 * replaces `connectNative` by requests to this server, which starts the bridge exactly as a
 * browser would. Elsewhere the tests use the browser's own native messaging.
 */

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export async function startRelay(bridge: string, origin: string, env: NodeJS.ProcessEnv) {
  const running = new Map<string, ReturnType<typeof spawn>>();
  const server = createServer((request, response) => {
    const id = request.url ?? "";
    response.setHeader("Access-Control-Allow-Origin", "*");
    if (request.method === "POST") {
      const body: Buffer[] = [];
      request.on("data", (d: Buffer) => body.push(d)).on("end", () => {
        const message = Buffer.concat(body);
        const head = Buffer.alloc(4);
        head.writeUInt32LE(message.length);
        running.get(id)?.stdin?.write(Buffer.concat([head, message]));
        response.end();
      });
      return;
    }
    const child = spawn(bridge, [origin, "--parent-window=0"], { env, stdio: ["pipe", "pipe", "inherit"] });
    running.set(id, child);
    response.write("\n");
    let buffer = Buffer.alloc(0);
    child.stdout.on("data", (d: Buffer) => {
      buffer = Buffer.concat([buffer, d]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE()) {
        const end = 4 + buffer.readUInt32LE();
        response.write(`${buffer.toString("utf8", 4, end)}\n`);
        buffer = buffer.subarray(end);
      }
    });
    child.on("exit", () => {
      running.delete(id);
      response.end();
    });
    // The browser closes its port, or ends.
    response.on("close", () => child.stdin.end());
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    running,
    close: () => {
      server.closeAllConnections();
      return new Promise((done) => server.close(done));
    },
  };
}

/** Put in front of the background script of the test build. */
export const shim = (address: string) => `
{
  const connectNative = () => {
    const url = "${address}/" + crypto.randomUUID(), ending = new AbortController(), [message, end] = [[], []];
    let queue = fetch(url, { signal: ending.signal }).then(async (r) => {
      (async () => {
        let text = "";
        for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
          const lines = (text + chunk).split("\\n");
          text = lines.pop();
          lines.filter(Boolean).forEach((l) => message.forEach((f) => f(JSON.parse(l))));
        }
        end.forEach((f) => f({ error: { message: "Native host has exited." } }));
      })().catch(() => {});
    });
    return {
      postMessage(m) { const body = JSON.stringify(m); queue = queue.then(() => fetch(url, { method: "POST", body })); },
      disconnect() { queue.then(() => ending.abort()); },
      onMessage: { addListener: (f) => message.push(f) },
      onDisconnect: { addListener: (f) => end.push(f) },
    };
  };
  const wrap = (object, changes) => new Proxy(object, { get: (o, k) => (k in changes ? changes[k] : o[k]) });
  Object.defineProperty(globalThis, "browser", { value: wrap(chrome, { runtime: wrap(chrome.runtime, { connectNative }) }) });
}
`;
