import assert from "node:assert/strict";
import { test } from "node:test";
import { isExcluded } from "../src/exclude.ts";

const at = (rules: unknown[], names: string[], paths: string[] = []) => isExcluded(rules, { names, paths }, "/home/me");

test("a name matches the whole name", () => {
  assert.ok(at(["client-work"], ["Client-Work"]));
  assert.ok(at(["client-*"], ["client-acme"]));
  assert.ok(!at(["client"], ["client-work"]));
  assert.ok(!at(["client-work"], ["other"], ["/home/me/client-work"]));
});

test("a path covers everything below it", () => {
  assert.ok(at(["~/secret"], [], ["/home/me/secret/a/b.txt"]));
  assert.ok(at(["~/secret/"], [], ["/home/me/secret"]));
  assert.ok(!at(["~/secret"], [], ["/home/me/secrets"]));
  assert.ok(at(["D:\\Private"], [], ["d:\\private\\notes"]));
  assert.ok(at(["D:/Work/*/internal"], [], ["D:\\Work\\acme\\internal\\x.rs"]));
  assert.ok(!at(["D:/Work/*/internal"], [], ["D:\\Work\\a\\b\\internal"]));
  assert.ok(at(["D:/Work/**/internal"], [], ["D:\\Work\\a\\b\\internal"]));
});

test("characters with a meaning in patterns are plain text", () => {
  assert.ok(at(["c++ (old)"], ["C++ (old)"]));
  assert.ok(!at(["a.b"], ["axb"]));
});

test("mistakes in the settings exclude nothing", () => {
  assert.ok(!at(["", "  ", 7, null], ["anything"], ["/"]));
});
