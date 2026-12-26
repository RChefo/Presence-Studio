import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanWorkspaceName, languageNames } from "../src/report.ts";

test("workspace names lose what the editor added, such as a server", () => {
  assert.equal(cleanWorkspaceName("api [SSH: build.internal.example]"), "api");
  assert.equal(cleanWorkspaceName("Tools (Workspace)"), "Tools");
  assert.equal(cleanWorkspaceName("Tools (Workspace) [WSL: Ubuntu]"), "Tools");
  assert.equal(cleanWorkspaceName("مشروع"), "مشروع");
  assert.equal(cleanWorkspaceName(undefined), undefined);
});

test("language names come from the installed extensions", () => {
  const names = languageNames([
    { id: "rust", aliases: ["Rust", "rust"] },
    { id: "rust", aliases: ["Other"] },
    { id: "odd", aliases: ["%missing%"] },
    { id: "bare" },
    null,
  ]);
  assert.equal(names.get("rust"), "Rust");
  assert.equal(names.get("plaintext"), "Plain Text");
  assert.equal(names.has("odd") || names.has("bare"), false);
});
