import assert from "node:assert/strict";
import { test } from "node:test";
import { isListed, isPrivate, patternsOf, siteOf, siteOfPattern } from "../src/hosts.ts";

test("a site is a host without www", () => {
  assert.equal(siteOf("https://www.youtube.com/watch?v=1"), "youtube.com");
  assert.equal(siteOf("https://GitHub.com./a"), "github.com");
  assert.equal(siteOf("http://localhost:3000/"), "localhost");
  assert.equal(siteOf("https://www.de/"), "www.de");
  assert.equal(siteOf("https://bücher.example/"), "xn--bcher-kva.example");
});

test("other pages have no site", () => {
  for (const url of [undefined, "", "about:blank", "chrome://settings", "file:///C:/a.html", "data:text/html,x", "http://[::1]/"]) {
    assert.equal(siteOf(url), undefined, url);
  }
});

test("the engine's rule for hosts below an entry", () => {
  assert.ok(isListed("github.com", ["github.com"]) && isListed("gist.github.com", ["github.com"]));
  assert.ok(!isListed("evilgithub.com", ["github.com"]) && !isListed("github.com", ["gist.github.com"]));
});

test("a permission covers one site and nothing else", () => {
  assert.deepEqual(patternsOf("github.com"), ["*://github.com/*", "*://www.github.com/*"]);
  assert.deepEqual(patternsOf("localhost"), ["*://localhost/*"]);
  assert.deepEqual(patternsOf("127.0.0.1"), ["*://127.0.0.1/*"]);
  for (const site of ["github.com", "docs.python.org", "localhost", "127.0.0.1"]) {
    for (const p of patternsOf(site)) assert.equal(siteOfPattern(p), site);
  }
  for (const wide of ["*://*/*", "<all_urls>", "*://*.github.com/*", "https://github.com/*"]) {
    assert.equal(siteOfPattern(wide), undefined, wide);
  }
});

test("mail and chat are never reported", () => {
  assert.ok(isPrivate("mail.google.com") && isPrivate("web.whatsapp.com") && isPrivate("eu.vault.bitwarden.com"));
  assert.ok(!isPrivate("google.com") && !isPrivate("github.com"));
});
