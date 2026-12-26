import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import messages from "../_locales/en/messages.json" with { type: "json" };
import { manifests } from "../build.mjs";
import { NO_POLICY, type LinkState, type Status } from "../src/protocol.ts";
import { viewOf } from "../src/view.ts";

const policy = { enabled: true, vars: ["page"], sites: ["github.com"], sitesOff: [] };
const status = (change: Partial<Status> = {}): Status => ({ link: "connected", policy, paused: false, sites: ["github.com"], ...change });

test("says why nothing is sent", () => {
  const title = (change: Partial<Status>) => viewOf(status(change), "github.com").title;
  assert.equal(title({}), "status_connected");
  assert.equal(title({ policy: NO_POLICY }), "status_disabled");
  assert.equal(title({ paused: true }), "status_paused");
  assert.equal(title({ paused: true, policy: NO_POLICY }), "status_disabled");
  assert.equal(title({ paused: true, link: "offline" }), "status_offline");
});

test("says when a site is on here but not in the application", () => {
  const view = viewOf(status({ sites: ["blog.example"] }), "blog.example");
  assert.deepEqual([view.note, view.noteTone, view.site?.on], ["site_not_in_app", "warn", true]);
  assert.equal(viewOf(status(), "github.com").note, "site_on");
  assert.equal(viewOf(status({ sites: ["blog.example"], link: "offline" }), "blog.example").note, "site_on", "nobody knows yet");
});

test("pages that cannot be reported", () => {
  assert.deepEqual([viewOf(status(), undefined).note, viewOf(status(), undefined).site], ["site_none", undefined]);
  const mail = viewOf(status({ sites: ["mail.google.com"] }), "mail.google.com");
  assert.deepEqual([mail.note, mail.site?.disabled, mail.site?.on], ["site_private", true, false]);
});

test("lists the last report completely", () => {
  const sent = { active: true, site: "github.com", vars: { page: "Issue #7", website: "GitHub" }, playback: { startMs: 1, endMs: 2 } };
  assert.deepEqual(viewOf(status({ sent }), undefined).sent.map((s) => s.label), ["site", "website", "page", "playback"]);
});

test("every text exists, and none is left over", () => {
  const used = new Set(["name", "description"]);
  for (const file of readdirSync(new URL("../src/", import.meta.url))) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const [, key] of source.matchAll(/["'](site_\w+)["']/g)) used.add(key!);
    for (const [, key] of source.matchAll(/data-text="(\w+)"/g)) used.add(key!);
  }
  for (const link of ["connecting", "missing", "forbidden", "failed", "offline", "refused", "connected"] as LinkState[]) {
    for (const change of [{ link }, { link, paused: true }, { link, policy: NO_POLICY }]) {
      const view = viewOf(status(change), undefined);
      used.add(view.title).add(view.detail);
    }
  }
  for (const label of ["site", "website", "page", "track", "artist", "album", "playback"]) used.add(`sent_${label}`);
  assert.deepEqual([...used].sort(), Object.keys(messages).sort());
});

test("the manifests ask for no more than is needed", () => {
  for (const [name, m] of Object.entries(manifests) as [string, any][]) {
    assert.deepEqual(m.permissions, ["activeTab", "alarms", "nativeMessaging", "scripting", "storage"], name);
    assert.equal(m.incognito, "not_allowed");
    assert.equal(m.host_permissions, undefined, "no site is on from the start");
    assert.equal(m.content_scripts, undefined);
    assert.equal(m.key, undefined, "stores refuse it");
    assert.equal(m.externally_connectable, undefined);
  }
  assert.ok(manifests.firefox.browser_specific_settings.gecko.data_collection_permissions.required.length);
});
