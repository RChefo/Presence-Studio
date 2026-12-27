import type { Rendered } from "@bindings/Rendered";
import { describe, expect, it } from "vitest";
import { arrange, listText, time } from "./layout";

const empty: Rendered = {
  appId: "", kind: "playing", name: "Game", details: null, detailsUrl: null, state: null, stateUrl: null, display: "name",
  large: null, small: null, buttons: [], startMs: null, endMs: null, party: null,
};
const image = (text: string | null) => ({ src: "x", text, url: null });
const full: Rendered = { ...empty, details: "Ranked", state: "In Queue", large: image("Map"), small: image("Rank"), buttons: [{ label: "Site", url: "https://a.b" }] };
const texts = (a: Rendered) => { const l = arrange(a, "App"); return [l.header, l.title.text, ...l.lines.map((x) => x.text)]; };

describe("order of the texts", () => {
  it("follows Discord for every type", () => {
    expect(texts(full)).toEqual(["Playing", "Game", "Ranked", "In Queue"]);
    expect(texts({ ...full, kind: "listening" })).toEqual(["Listening to Game", "Ranked", "In Queue", "Map"]);
    expect(texts({ ...full, kind: "watching" })).toEqual(["Watching Game", "Ranked", "In Queue"]);
    expect(texts({ ...full, kind: "competing" })).toEqual(["Competing in Game", "Ranked", "In Queue", "Map"]);
  });
  it("uses the name as title when there is no first line", () => {
    expect(texts({ ...full, kind: "listening", details: null })).toEqual(["Listening to", "Game", "In Queue", "Map"]);
    expect(texts({ ...empty, name: null })).toEqual(["Playing", "App"]);
  });
  it("moves the state into the party, for Playing only", () => {
    const party = { size: 1, max: 4 };
    expect(arrange({ ...full, party }, "")).toMatchObject({ party: "In Queue (1 of 4)", lines: [{ part: "details" }] });
    expect(arrange({ ...full, state: null, party }, "").party).toBe("1 of 4");
    expect(arrange({ ...full, kind: "watching", party }, "").party).toBeNull();
  });
});

it("hides the buttons from their owner", () => {
  expect(arrange(full, "", "friends").buttons).toEqual(["Site"]);
  expect(arrange(full, "", "me").buttons).toEqual([]);
});

it("puts a lonely small image in the large place", () => {
  expect(arrange(full, "")).toMatchObject({ large: "large", small: true });
  expect(arrange({ ...full, large: null }, "")).toMatchObject({ large: "small", small: false });
  expect(arrange(empty, "").large).toBe("icon");
});

it("shows one value in the member list and falls back to the name", () => {
  expect(listText({ ...full, display: "details" }, "").text).toBe("Ranked");
  expect(listText({ ...full, display: "state", state: null }, "").text).toBe("Game");
});

it("reads season and episode from the caption", () => {
  expect(arrange({ ...full, kind: "watching", large: image("Season 1, Episode 2") }, "").episode).toBe("S1E2");
});

describe("time", () => {
  const at = 1_000_000_000_000;
  it("counts from the start, or from the moment the activity appeared", () => {
    expect(time({ ...empty, startMs: at - 724_000 }, at, at)).toEqual({ type: "text", text: "12:04", down: false });
    expect(time(empty, at - 42_000, at)).toMatchObject({ text: "0:42" });
  });
  it("counts down to an end, except for music", () => {
    const a = { ...empty, startMs: at - 60_000, endMs: at + 90_000 };
    expect(time(a, at - 60_000, at)).toEqual({ type: "text", text: "1:30", down: true });
    expect(time({ ...a, kind: "competing" }, at, at + 999_000)).toMatchObject({ down: false, text: "2:30" });
    expect(time({ ...a, kind: "listening", startMs: null }, at, at + 5_000)).toMatchObject({ down: false, text: "0:05" });
  });
  it("draws a bar with padded labels for listening and watching", () => {
    const a = { ...empty, kind: "listening" as const, startMs: at - 65_000, endMs: at + 157_000 };
    expect(time(a, at, at)).toMatchObject({ type: "bar", done: "01:05", total: "03:42" });
    expect(time(a, at, at + 999_000)).toMatchObject({ done: "03:42", part: 1 });
  });
});
