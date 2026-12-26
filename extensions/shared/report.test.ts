import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Pacer, permitted } from "./report.ts";

test("only allowed and known values are reported", () => {
  const values: Record<string, string | undefined> = { project: "demo", filename: "secret.txt", language: "Rust", line: " ", workspace: undefined };
  assert.deepEqual(permitted(values, new Set(["project", "language", "line", "workspace"])), { project: "demo", language: "Rust" });
  assert.deepEqual(permitted(values, new Set()), {});
});

test("long values are cut without breaking a character", () => {
  const cut = permitted({ filename: "😀".repeat(400) }, new Set(["filename"])).filename;
  assert.equal(cut, "😀".repeat(256));
});

test("many events become one report a second, and an idle editor has no timer", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    let line = 0;
    const sent: { line: number }[] = [];
    const pacer = new Pacer(() => ({ line }), (r) => sent.push(r));
    // Ten seconds of typing, one event every 10 ms.
    for (let i = 0; i < 1000; i++) {
      line++;
      pacer.poke();
      mock.timers.tick(10);
    }
    mock.timers.tick(2000);
    assert.ok(sent.length >= 10 && sent.length <= 11, String(sent.length));
    assert.equal(sent.at(-1)?.line, 1000, "the last state always arrives");

    pacer.poke();
    mock.timers.tick(2000);
    const before = sent.length;
    mock.timers.tick(3_600_000);
    assert.equal(sent.length, before, "nothing changed, nothing is sent");

    pacer.forget();
    pacer.poke();
    mock.timers.tick(2000);
    assert.equal(sent.length, before + 1, "a new connection gets the current state");

    pacer.poke();
    pacer.stop();
    line++;
    mock.timers.tick(2000);
    assert.equal(sent.length, before + 1);
  } finally {
    mock.timers.reset();
  }
});
