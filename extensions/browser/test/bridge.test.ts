import assert from "node:assert/strict";
import { test } from "node:test";
import product from "../../product.json" with { type: "json" };
import { Bridge, reasonOf } from "../src/bridge.ts";

class Port {
  sent: unknown[] = [];
  closed = false;
  receive: (m: unknown) => void = () => {};
  end: () => void = () => {};
  onMessage = { addListener: (f: (m: unknown) => void) => void (this.receive = f) };
  onDisconnect = { addListener: (f: (p: unknown) => void) => void (this.end = () => f(this)) };
  postMessage(m: unknown) { this.sent.push(m); }
  disconnect() { this.closed = true; }
}

test("the browser's words become a reason", () => {
  assert.equal(reasonOf("Specified native messaging host not found."), "missing");
  assert.equal(reasonOf("No such native application io.github.rchefo.presence_studio"), "missing");
  assert.equal(reasonOf("Access to the specified native messaging host is forbidden."), "forbidden");
  assert.equal(reasonOf("Native host has exited."), "failed");
  assert.equal(reasonOf(undefined), "failed");
});

test("introduces itself, follows the engine, and closes", () => {
  const [ports, states]: [Port[], string[]] = [[], []];
  let error: string | undefined;
  const connect = (host: string) => {
    assert.equal(host, product.nativeHost);
    return ports[ports.push(new Port()) - 1]!;
  };
  const bridge = new Bridge(connect, () => error, () => states.push(bridge.state));
  bridge.open("Test Browser");
  bridge.open("Test Browser");
  assert.equal(ports.length, 1, "one connection is enough");
  const port = ports[0]!;
  assert.deepEqual(port.sent, [{ name: "Test Browser" }]);

  port.receive({ event: "engine", state: "offline" });
  port.receive({ event: "engine", state: "connected" });
  port.receive({ event: "policy", enabled: true, vars: ["page", 1], sites: ["github.com"], sitesOff: ["gist.github.com", 7] });
  assert.deepEqual(bridge.policy, { enabled: true, vars: ["page"], sites: ["github.com"], sitesOff: ["gist.github.com"] });
  for (const odd of [null, 7, {}, { event: "engine", state: "nonsense" }, { event: "future" }]) port.receive(odd);
  assert.equal(bridge.state, "connected");

  port.receive({ event: "engine", state: "offline" });
  assert.equal(bridge.policy.enabled, false, "permissions end with the engine");

  error = "Native host has exited.";
  port.end();
  assert.deepEqual([bridge.state, bridge.isOpen], ["failed", false]);

  bridge.open("Test Browser");
  bridge.close();
  bridge.close();
  assert.ok(ports[1]?.closed);
  ports[1]?.receive({ event: "policy", enabled: true });
  assert.equal(bridge.state, "idle", "a closed connection has no say");
  assert.deepEqual(states, ["connecting", "offline", "connected", "offline", "failed", "connecting", "idle"]);
});
