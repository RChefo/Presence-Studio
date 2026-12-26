import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import product from "../../product.json" with { type: "json" };
import manifest from "../package.json" with { type: "json" };
import { Link, dataDir, isLocalAddress, parsePolicy } from "../src/link.ts";

const until = async (what: string, ready: () => unknown) => {
  const end = Date.now() + 5000;
  while (!ready()) {
    assert.ok(Date.now() < end, `timed out: ${what}`);
    await new Promise((done) => setTimeout(done, 10));
  }
};

test("the data directory follows docs/PROTOCOL.md", () => {
  const slashes = (s: string) => s.replaceAll("\\", "/");
  assert.equal(dataDir({ PRESENCE_STUDIO_DIR: "/x" }, "linux"), "/x");
  assert.equal(slashes(dataDir({ LOCALAPPDATA: "C:\\L" }, "win32")), "C:/L/io.github.rchefo.presence-studio");
  assert.equal(slashes(dataDir({ HOME: "/Users/me" }, "darwin")), "/Users/me/Library/Application Support/Presence Studio");
  assert.equal(slashes(dataDir({ HOME: "/home/me" }, "linux")), "/home/me/.local/share/presence-studio");
  assert.equal(slashes(dataDir({ HOME: "/home/me", XDG_DATA_HOME: "/d" }, "linux")), "/d/presence-studio");
});

test("only addresses on this computer are used", () => {
  assert.ok(isLocalAddress("\\\\.\\pipe\\presence-studio-1", "win32"));
  for (const bad of ["\\\\server\\pipe\\x", "\\\\.\\pipe\\..\\x", "127.0.0.1:80", "", "C:\\x"]) {
    assert.ok(!isLocalAddress(bad, "win32"), bad);
  }
  assert.ok(isLocalAddress("/run/engine.sock", "linux"));
  assert.ok(!isLocalAddress("engine.sock", "linux"));
});

test("anything that is not a policy is ignored", () => {
  const policy = parsePolicy('{"event":"policy","enabled":true,"vars":["line",7],"sites":[]}');
  assert.deepEqual([policy?.enabled, [...(policy?.vars ?? [])]], [true, ["line"]]);
  for (const line of ["", "null", "[]", "{", '{"event":"quit"}']) assert.equal(parsePolicy(line), undefined, line);
});

test("the manifest uses the shared product name", () => {
  assert.equal(manifest.name, product.slug);
  assert.ok(manifest.repository.url.startsWith(product.repository));
});

/** A small stand-in for the engine. The real one is used in `e2e`. */
class Pretend {
  readonly lines: string[] = [];
  readonly sockets = new Set<Socket>();
  private readonly server: Server;

  constructor(dir: string, greet: boolean) {
    const address = process.platform === "win32" ? `\\\\.\\pipe\\ps-link-test-${process.pid}` : join(dir, "engine.sock");
    this.server = createServer((s) => {
      this.sockets.add(s);
      s.on("error", () => {});
      s.on("data", (d) => this.lines.push(...d.toString().split("\n").filter(Boolean)));
      if (!greet) return void s.end();
      // In two pieces, as a pipe may deliver it.
      s.write('{"event":"policy","enabled":true,');
      setTimeout(() => s.write('"vars":["language"],"sites":[]}\n'), 20);
    });
    this.server.listen(address, () => writeFileSync(join(dir, "endpoint"), address));
  }

  close(dir: string) {
    rmSync(join(dir, "endpoint"), { force: true });
    for (const s of this.sockets) s.destroy();
    return new Promise((done) => this.server.close(done));
  }
}

test("waits for the engine, reconnects, and withdraws by closing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps-link-"));
  const link = new Link(dir, "Test Editor", () => {});
  link.start();
  await new Promise((done) => setTimeout(done, 100));
  assert.equal(link.state, "offline");

  for (let round = 0; round < 2; round++) {
    const engine = new Pretend(dir, true);
    // Well below the first pause, so the watcher found it.
    await until("connected", () => link.state === "connected");
    assert.ok(link.policy.enabled && link.policy.vars.has("language"));
    link.send({ active: true, vars: { language: "Rust" } });
    await until("report", () => engine.lines.length === 2);
    assert.deepEqual(JSON.parse(engine.lines[0] ?? ""), { protocol: 1, role: "editor", name: "Test Editor" });
    assert.deepEqual(JSON.parse(engine.lines[1] ?? ""), { active: true, vars: { language: "Rust" } });
    if (round === 0) {
      // The engine keeps the connection open, but listens no more.
      for (const s of engine.sockets) s.write('{"event":"reconnect"}\n');
      await until("a new connection", () => engine.sockets.size === 2 && link.state === "connected");
      await engine.close(dir);
      await until("offline", () => link.state === "offline");
      assert.ok(!link.policy.enabled, "permissions end with the connection");
    } else {
      link.stop();
      await until("withdrawn", () => [...engine.sockets].every((s) => s.destroyed));
      await engine.close(dir);
    }
  }
  rmSync(dir, { recursive: true });
});

test("an engine that hangs up at once is not mistaken for one that is not running", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps-link-"));
  const engine = new Pretend(dir, false);
  const link = new Link(dir, "Test Editor", () => {});
  link.start();
  await until("refused", () => link.state === "refused");
  link.stop();
  await engine.close(dir);
  rmSync(dir, { recursive: true });
});
