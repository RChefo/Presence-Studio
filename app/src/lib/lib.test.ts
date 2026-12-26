import { describe, expect, it } from "vitest";
import type { Profile } from "@bindings/Profile";
import { EngineError } from "@/engine/client";
import { refusedParts, report } from "@/settings/report";
import { isFull } from "./errors";
import { EMPTY_LIBRARY, readFile, writeFile } from "./library-file";
import { clock, dayText, duration, minuteToText, textToMinute } from "./time";

describe("time", () => {
  it("writes timers like Discord", () => {
    expect([clock(-5), clock(7.9), clock(247), clock(4328)]).toEqual(["0:00", "0:07", "4:07", "1:12:08"]);
  });
  it("converts minutes of the day both ways", () => {
    for (const m of [0, 59, 540, 1439]) expect(textToMinute(minuteToText(m))).toBe(m);
    expect(textToMinute("")).toBeNull();
  });
  it("names days and lengths", () => {
    expect([dayText(127), dayText(31), dayText(96), dayText(0b101)]).toEqual(["every day", "weekdays", "weekends", "Mon, Wed"]);
    expect([duration(60), duration(90)]).toEqual(["1 hour", "90 minutes"]);
  });
});

describe("library files", () => {
  it("reads what it wrote", () => {
    expect(readFile(writeFile({}))).toEqual(EMPTY_LIBRARY);
  });
  it("refuses other files and newer versions", () => {
    for (const text of ["", "[]", "{}", '{"format":"x","library":{}}', '{"format":"presence-studio","version":99,"library":{}}']) expect(readFile(text)).toBeNull();
  });
  it("keeps shortcuts only in the file with everything", () => {
    const library = { profiles: [{ name: "a", shortcut: "Ctrl+Alt+1" } as Profile] };
    expect(readFile(writeFile(library))?.profiles[0]?.shortcut).toBe("");
    expect(readFile(writeFile(library, { shortcuts: true }))?.profiles[0]?.shortcut).toBe("Ctrl+Alt+1");
  });
  it("drops entries that are not objects", () => {
    expect(readFile('{"format":"presence-studio","version":1,"library":{"profiles":[1,null,{"name":"a"}],"rules":"x"}}')).toMatchObject({ profiles: [{ name: "a" }], rules: [] });
  });
});

it("keeps everything personal out of the problem report", () => {
  const secret = "SECRET";
  const text = report({
    state: {
      version: "1.2.3", connection: { type: "connected", user: { username: secret, global_name: secret, id: secret } }, reason: { type: "rule", id: secret },
      rendered: { name: secret }, confirmed: true, refused: secret, droppedImages: [secret], paused: false, private: false, builtInApp: false, sources: [{ kind: "editor", name: secret }],
      startsAtLogin: false, capabilities: { idle: true }, notices: [], foreground: { key: secret, path: secret }, values: { project: secret },
    },
    library: { profiles: [{ name: secret }], rules: [], apps: [{ name: secret }] },
    settings: { appId: "123456789012345678", detection: { enabled: true, mode: "order" }, integrations: { editor: true, sites: { [secret]: true } } },
  } as never);
  expect(text).toContain("Version: 1.2.3");
  expect(text).not.toMatch(/SECRET|123456789012345678/);
});

it("keeps only Discord's own words of a refusal", () => {
  expect(refusedParts('child "activity" fails because [child "details" fails because ["details" length must be at least 2 characters long]]')).toBe("details length must be at least 2 characters long");
  expect(refusedParts('"SECRET" is not allowed, "state" with value "SECRET" fails, "SECRET" must be a string')).toBe("for another reason");
});

it("tells a full library from a value that cannot be used", () => {
  for (const text of ["too many profiles", "too many automations", "too many applications", "the library is too large"]) expect(isFull(new EngineError("invalid", text))).toBe(true);
  expect(isFull(new EngineError("invalid", "an entry is too long"))).toBe(false);
  expect(isFull(new EngineError("disk", "too many open files"))).toBe(false);
  expect(isFull(new Error("too many profiles"))).toBe(false);
});
