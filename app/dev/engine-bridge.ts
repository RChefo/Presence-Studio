import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { type Socket, connect } from "node:net";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * Lets the interface run in an ordinary browser against the real engine, for development and
 * end-to-end tests. It exists only in the Vite dev server and never ships.
 *
 * PS_DATA   data directory of the engine (default: target/dev-data)
 * PS_ENGINE engine program (default: target/debug)
 *
 * A page opened with `?engine=name` gets an engine of its own, with its own data and, if
 * PRESENCE_STUDIO_DISCORD is set, its own Discord address that ends in `-name`. With a name that
 * starts with `source` it is one that was built without a Discord application ID.
 */
export function engineBridge(): Plugin {
  const root = resolve(import.meta.dirname, "../..");
  const base = resolve(root, process.env.PS_DATA ?? "target/dev-data");
  const exe = process.platform === "win32" ? "presence-engine.exe" : "presence-engine";
  const program = resolve(root, process.env.PS_ENGINE ?? join("target/debug", exe));
  const engines = new Map<string, ChildProcess>();

  const address = (dir: string) => {
    try {
      return readFileSync(join(dir, "endpoint"), "utf8");
    } catch {
      return undefined;
    }
  };

  const open = async (name: string): Promise<Socket> => {
    const dir = name ? join(base, name) : base;
    const discord = process.env.PRESENCE_STUDIO_DISCORD;
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 100; i++) {
      const path = address(dir);
      if (path) {
        const socket = await new Promise<Socket | undefined>((done) => {
          const s = connect(path, () => done(s));
          s.once("error", () => done(undefined));
        });
        if (socket) return socket;
      }
      if (!engines.has(name) && existsSync(program)) {
        const engine = spawn(program, ["--background"], {
          env: { ...process.env, PRESENCE_STUDIO_DISCORD: discord ? discord + (name && `-${name}`) : "none", PRESENCE_STUDIO_DIR: dir, ...(name.startsWith("source") && { PRESENCE_STUDIO_APP_ID: "" }) },
          stdio: "ignore",
        });
        engine.once("exit", () => engines.delete(name));
        engines.set(name, engine);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("the engine did not answer");
  };

  return {
    name: "engine-bridge",
    apply: "serve",
    configureServer(server) {
      const sockets = new Map<object, Socket>();
      server.ws.on("engine:connect", async (wanted: unknown, client) => {
        sockets.get(client)?.destroy();
        try {
          const socket = await open(typeof wanted === "string" && /^[\w-]{1,40}$/.test(wanted) ? wanted : "");
          sockets.set(client, socket);
          socket.write(`${JSON.stringify({ protocol: 1, role: "interface", name: "Browser" })}\n`);
          let rest = "";
          socket.setEncoding("utf8");
          socket.on("data", (chunk: string) => {
            const lines = (rest + chunk).split("\n");
            rest = lines.pop() ?? "";
            for (const line of lines) client.send("engine:line", line);
          });
          socket.on("close", () => {
            if (sockets.get(client) === socket) client.send("engine:line", "");
          });
          socket.on("error", () => socket.destroy());
          client.send("engine:ready", null);
        } catch (error) {
          client.send("engine:failed", String(error));
        }
      });
      server.ws.on("engine:send", (line: string, client) => void sockets.get(client)?.write(`${line}\n`));
      server.ws.on("connection", (socket) => {
        socket.on("close", () => {
          for (const [client, s] of sockets) {
            if ((client as { socket?: unknown }).socket === socket) {
              s.destroy();
              sockets.delete(client);
            }
          }
        });
      });
      server.httpServer?.once("close", () => engines.forEach((e) => e.kill()));
    },
  };
}
