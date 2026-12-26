import { describe, expect, it } from "vitest";
import { drawings, artUrl } from "@/art";
import { STARTERS, catalogue, starter } from "./catalogue";
import { CATEGORIES, readTemplate, writeTemplate } from "./format";

const good = { format: 1, id: "a", name: "A", category: "gaming", activity: { details: "Playing" } };
const refused = (change: object) => {
  const r = readTemplate({ ...good, ...change });
  return r.ok ? "accepted" : r.problem;
};

describe("catalogue", () => {
  it("has a template for every category and every starter", () => {
    expect(new Set(catalogue.map((x) => x.category))).toEqual(new Set(CATEGORIES));
    expect(STARTERS.map((id) => starter(id)?.id)).toEqual(STARTERS);
    expect(new Set(catalogue.map((x) => x.id)).size).toBe(catalogue.length);
  });
});

describe("reading a template", () => {
  it("fills in what is missing", () => {
    const r = readTemplate(good);
    expect(r.ok && r.template.activity).toMatchObject({ kind: "playing", details: "Playing", state: "", buttons: [], timer: { type: "none" }, party: null, appId: "" });
  });
  it.each([
    ["another format", { format: 2 }],
    ["an unknown key", { script: "alert(1)" }],
    ["an application ID", { activity: { appId: "123456789012345678" } }],
    ["a script link", { activity: { buttons: [{ label: "x", url: "javascript:alert(1)" }] } }],
    ["an insecure link", { activity: { detailsUrl: "http://example.com" } }],
    ["a local image", { activity: { large: { src: "file:///etc/passwd" } } }],
    ["an inline image", { activity: { large: { src: "data:image/png;base64,AA" } } }],
    ["unknown artwork", { activity: { large: { src: "art:nope" } } }],
    ["three buttons", { activity: { buttons: Array(3).fill({ label: "x", url: "https://a.b" }) } }],
    ["hidden direction marks", { name: "a\u202Eb" }],
    ["a line break", { activity: { state: "a\nb" } }],
    ["a long text", { activity: { state: "x".repeat(129) } }],
    ["a bad identifier", { id: "../x" }],
    ["an endless timer", { activity: { timer: { type: "countdown", minutes: 1e9 } } }],
  ])("refuses %s", (_, change) => expect(refused(change)).not.toBe("accepted"));
  it("refuses what is not an object", () => {
    for (const v of [null, 1, "x", [], undefined]) expect(readTemplate(v).ok).toBe(false);
  });
  it("says in plain words what is wrong and where", () => {
    expect(refused({ activity: { state: "x".repeat(129) } })).toBe("The entry “state” is longer than 128 characters.");
    expect(refused({ activity: { detailsUrl: "http://example.com" } })).toBe("The entry “detailsUrl” has to be an address that starts with https://.");
    const whole = readTemplate([]);
    expect(!whole.ok && whole.problem).not.toContain("entry");
  });
});

it("writes a file that reads back the same, without the application ID", () => {
  for (const x of catalogue) {
    const file = JSON.parse(JSON.stringify(writeTemplate(x.name, x.icon, x.subject, { ...x.activity, appId: "123456789012345678" })));
    const back = readTemplate(file);
    expect(back.ok ? back.template.activity : back.problem).toEqual(x.activity);
  }
});
it("names artwork by its own name", () => {
  const x = starter("coding")!;
  expect(x.activity.large.src).toBe(artUrl(drawings[0]!));
});
