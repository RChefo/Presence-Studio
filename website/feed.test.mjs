import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { compare, feeds, load } from "./feed.mjs";

const release = (tag, more = {}) => ({
  tag_name: tag, draft: false, prerelease: tag.includes("-"), body: `Notes of ${tag}`, published_at: "2026-12-25T00:00:00Z",
  assets: ["Presence Studio_1_x64-setup.exe", "Presence.Studio_1_amd64.AppImage", "Presence.Studio_1_amd64.deb", "Presence.Studio-1-1.x86_64.rpm"].flatMap((name) => [name, `${name}.sig`]).map((name) => ({ name, browser_download_url: `https://x/${tag}/${name}` })),
  ...more,
});
const signature = async (a) => `signature of ${a.browser_download_url}\n`;

test("orders versions", () => {
  const sorted = ["1.0.0-alpha", "1.0.0-beta.2", "1.0.0-beta.10", "1.0.0-rc.1", "1.0.0", "1.0.1", "1.2.0", "1.10.0"];
  assert.deepEqual([...sorted].reverse().sort(compare), sorted);
});

test("full releases for everyone, early ones only for beta", async () => {
  const { stable, beta } = await feeds([release("v1.0.0"), release("v1.1.0-beta.1"), release("v2.0.0", { draft: true }), release("art-1"), release("updates", { prerelease: true })], signature);
  assert.equal(stable.version, "1.0.0");
  assert.equal(beta.version, "1.1.0-beta.1");
  assert.deepEqual(Object.keys(stable.platforms), ["windows-x86_64", "linux-x86_64", "linux-x86_64-deb", "linux-x86_64-rpm"]);
  assert.equal(stable.platforms["windows-x86_64"].signature, "signature of https://x/v1.0.0/Presence Studio_1_x64-setup.exe.sig");
});

test("beta moves on to a newer full release", async () => {
  assert.equal((await feeds([release("v1.1.0-beta.1"), release("v1.1.0")], signature)).beta.version, "1.1.0");
});

test("never offers a package without a signature", async () => {
  const bare = release("v1.0.0");
  bare.assets = bare.assets.filter((a) => !a.name.endsWith(".sig"));
  assert.equal((await feeds([bare], signature)).stable, null);
});

test("reads the signatures of a private repository with the token, and never sends it on", async (t) => {
  const seen = [];
  const serve = (answer) => new Promise((ready) => {
    const s = createServer((q, a) => (seen.push(q.headers), answer(q, a))).listen(0, "127.0.0.1", () => ready(`http://127.0.0.1:${s.address().port}`));
    t.after(() => (s.closeAllConnections(), s.close()));
  });
  const files = await serve((_, a) => a.end("the signature"));
  const api = await serve((q, a) => (q.headers.authorization === "Bearer secret" ? a.writeHead(302, { location: files }).end() : a.writeHead(404).end()));
  assert.equal(await load({ name: "a.sig", url: api }, "secret"), "the signature");
  assert.equal(seen[0].accept, "application/octet-stream");
  assert.equal(seen[1].authorization, undefined);
  await assert.rejects(load({ name: "a.sig", url: api }, ""), /a\.sig: 404/);
});
