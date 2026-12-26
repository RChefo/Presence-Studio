import assert from "node:assert/strict";
import { test } from "node:test";
import { SITES, describe, matchPath } from "../src/sites.ts";

const page = (site: string, path: string, title: string, more: { query?: string; name?: string } = {}) =>
  describe({ site, path, title, query: "", ...more });

test("GitHub", () => {
  const at = (path: string, title: string, query = "") => page("github.com", path, title, { query });
  assert.deepEqual(at("/a/b/pull/42/files", "Fix it by me · Pull Request #42 · a/b · GitHub"), { website: "GitHub", page: "Pull request #42" });
  assert.equal(at("/a/b/issues/7", "Crash · Issue #7 · a/b · GitHub").page, "Issue #7");
  assert.equal(at("/a/b/issues", "Issues · a/b · GitHub").page, "Issues · a/b");
  assert.equal(at("/rust-lang/rust", "GitHub - rust-lang/rust: Empowering everyone").page, "rust-lang/rust: Empowering everyone");
  assert.equal(at("/", "GitHub").page, undefined);
  for (const path of ["/settings/profile", "/notifications", "/login", "/search"]) assert.deepEqual(at(path, "Secret"), { website: "GitHub" });
  assert.equal(at("/a/b/search", "Search · a/b", "?q=password").page, "Search · a/b");
});

test("YouTube", () => {
  assert.deepEqual(page("youtube.com", "/watch", "(12) Lecture 3 - Linear Algebra - YouTube", { query: "?v=x" }), {
    website: "YouTube",
    page: "Lecture 3 - Linear Algebra",
  });
  assert.deepEqual(page("youtube.com", "/results", "my search - YouTube", { query: "?search_query=my+search" }), { website: "YouTube" });
  assert.equal(page("youtube.com", "/feed/history", "Watch history - YouTube").page, undefined);
  assert.equal(page("music.youtube.com", "/watch", "Song - YouTube Music").website, "YouTube Music");
});

test("documentation and courses", () => {
  assert.deepEqual(page("developer.mozilla.org", "/en-US/docs/Web/API", "Web APIs | MDN"), { website: "MDN Web Docs", page: "Web APIs" });
  assert.deepEqual(page("en.wikipedia.org", "/wiki/Ada", "Ada Lovelace - Wikipedia"), { website: "Wikipedia", page: "Ada Lovelace" });
  assert.deepEqual(page("doc.rust-lang.org", "/std", "std - Rust"), { website: "Rust documentation", page: "std" });
  assert.equal(page("coursera.org", "/learn/x", "Machine Learning | Coursera").page, "Machine Learning");
});

test("a site without an entry", () => {
  assert.deepEqual(page("blog.example", "/a", "My post | Example Blog", { name: "Example Blog" }), { website: "Example Blog", page: "My post" });
  assert.deepEqual(page("blog.example", "/a", "My post"), { website: "blog.example", page: "My post" });
  assert.deepEqual(page("blog.example", "/", "  "), { website: "blog.example" });
  assert.equal(page("مثال.example", "/", "درس الجبر - مثال", { name: "مثال" }).page, "درس الجبر");
  // A name with characters that mean something in a pattern.
  assert.equal(page("x.example", "/", "Post - C++ (blog)", { name: "C++ (blog)" }).page, "Post");
});

test("what the user typed, and mail addresses, stay private", () => {
  const search = { query: "?q=Embarrassing%20Illness&page=2" };
  assert.equal(page("search.example", "/", "embarrassing illness - Search", search).page, undefined);
  assert.equal(page("shop.example", "/item", "Blue chair", { query: "?ref=blue" }).page, "Blue chair");
  assert.equal(page("app.example", "/", "Inbox – me@example.com").page, undefined);
});

test("paths match from the beginning", () => {
  assert.deepEqual(matchPath("/:a/x/:b", "/1/x/2/more"), { a: "1", b: "2" });
  assert.equal(matchPath("/:a/x", "/1"), undefined);
  assert.equal(matchPath("/feed", "/feeds"), undefined);
});

test("every entry is complete and its patterns use only their own names", () => {
  for (const s of SITES) {
    assert.ok(s.website && s.hosts.length, JSON.stringify(s));
    assert.ok(s.hosts.every((h) => h === h.toLowerCase() && !h.startsWith("www.")));
    for (const [path, name] of Object.entries(s.pages ?? {})) {
      for (const [, key] of name.matchAll(/:(\w+)/g)) assert.ok(path.includes(`:${key}`), `${path} → ${name}`);
    }
  }
});
