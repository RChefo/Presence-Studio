import assert from "node:assert/strict";
import { test } from "node:test";
import { mainPlayer, playbackOf, readMedia, type Player } from "../src/media.ts";
import type { Policy } from "../src/protocol.ts";
import { makeReport, sameReport, type OpenPage, type Situation } from "../src/report.ts";

const policy: Policy = { enabled: true, vars: ["website", "page", "track", "artist"], sites: ["github.com", "youtube.com"], sitesOff: [] };
const github: OpenPage = { site: "github.com", website: "GitHub", page: "Issue #7", order: 1 };
const song: OpenPage = {
  site: "youtube.com",
  website: "YouTube",
  page: "Song",
  order: 2,
  media: { track: "Song", artist: "Band", album: "Hidden", playback: { startMs: 1000, endMs: 5000 } },
};
const at = (change: Partial<Situation>) =>
  makeReport({ pages: new Map([[1, github], [2, song]]), sites: ["github.com", "youtube.com"], policy, paused: false, ...change });
const nothing = { active: false, vars: {} };

test("the page in front goes first, then what plays", () => {
  assert.deepEqual(at({ front: 1 }), { active: true, site: "github.com", vars: { website: "GitHub", page: "Issue #7" } });
  const music = { active: true, site: "youtube.com", vars: { website: "YouTube", page: "Song", track: "Song", artist: "Band" }, playback: { startMs: 1000, endMs: 5000 } };
  assert.deepEqual(at({ front: 2 }), music);
  assert.deepEqual(at({ front: undefined }), music, "it plays while another window is in front");
  assert.deepEqual(at({ front: 99 }), music, "it plays behind a page that is not reported");
  assert.deepEqual(at({ front: undefined, pages: new Map([[1, github]]) }), nothing, "a page behind another window is not active");
});

test("both the browser and the application have to allow a site", () => {
  assert.deepEqual(at({ front: 1, pages: new Map([[1, github]]), sites: [] }), nothing);
  assert.deepEqual(at({ front: 1, pages: new Map([[1, github]]), policy: { ...policy, sites: [] } }), nothing);
  const gist = { ...github, site: "gist.github.com" };
  const closest = (sitesOff: string[]) => at({ front: 1, pages: new Map([[1, gist]]), sites: [gist.site], policy: { ...policy, sitesOff } });
  assert.equal(closest([])?.active, true);
  assert.deepEqual(closest([gist.site]), nothing);
  const mail = { ...github, site: "mail.google.com" };
  assert.deepEqual(at({ front: 1, pages: new Map([[1, mail]]), sites: [mail.site], policy: { ...policy, sites: ["google.com"] } }), nothing);
});

test("a pause withdraws everything, and without permission nothing is said at all", () => {
  assert.deepEqual(at({ front: 1, paused: true }), nothing);
  assert.equal(at({ front: 1, policy: { ...policy, enabled: false } }), undefined);
});

test("only allowed variables are sent", () => {
  assert.deepEqual(at({ front: 1, policy: { ...policy, vars: ["website"] } })?.vars, { website: "GitHub" });
  assert.deepEqual(at({ front: 1, policy: { ...policy, vars: [] } }), { active: true, site: "github.com", vars: {} });
});

test("small moves of the position are the same report", () => {
  const r = (startMs: number) => ({ active: true, vars: {}, playback: { startMs, endMs: startMs + 60_000 } });
  assert.ok(sameReport(r(0), r(2000)) && !sameReport(r(0), r(3000)));
  assert.ok(!sameReport(r(0), { active: true, vars: {} }));
  assert.ok(!sameReport({ active: true, vars: {} }, { active: true, vars: { page: "x" } }));
});

const player = (change: Partial<Player> = {}): Player => ({
  currentTime: 30, duration: 120, ended: false, loop: false, muted: false, paused: false, playbackRate: 1, readyState: 4, ...change,
});

test("playback times follow position and speed", () => {
  assert.deepEqual(playbackOf(player(), 100_000), { startMs: 70_000, endMs: 190_000 });
  assert.deepEqual(playbackOf(player({ playbackRate: 2 }), 100_000), { startMs: 85_000, endMs: 145_000 });
  for (const live of [{ duration: Infinity }, { duration: NaN }, { duration: 0 }, { playbackRate: 0 }]) {
    assert.equal(playbackOf(player(live), 0), undefined, JSON.stringify(live));
  }
});

test("decoration and stopped players are ignored", () => {
  const [film, clip] = [player({ duration: 3000 }), player({ duration: 10 })];
  assert.equal(mainPlayer([clip, film, player({ duration: 9999, muted: true })]), film);
  for (const off of [{ paused: true }, { ended: true }, { readyState: 0 }, { muted: true, loop: true }]) {
    assert.equal(mainPlayer([player(off)]), undefined, JSON.stringify(off));
  }
});

test("media is described by the page, and never made up", () => {
  const metadata = { title: "Song", artist: "Band", album: "" };
  assert.deepEqual(readMedia([player()], { metadata, playbackState: "none" }, 100_000), {
    track: "Song", artist: "Band", playback: { startMs: 70_000, endMs: 190_000 },
  });
  assert.deepEqual(readMedia([player()], { metadata: null, playbackState: "none" }, 100_000), { playback: { startMs: 70_000, endMs: 190_000 } });
  assert.deepEqual(readMedia([], { metadata, playbackState: "playing" }, 0), { track: "Song", artist: "Band" });
  assert.equal(readMedia([player({ paused: true })], { metadata, playbackState: "paused" }, 0), undefined);
});
