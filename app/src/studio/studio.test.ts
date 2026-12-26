import { describe, expect, it } from "vitest";
import type { Issue } from "@bindings/Issue";
import type { Profile } from "@bindings/Profile";
import type { State } from "@bindings/State";
import { EMPTY_ACTIVITY } from "@/profiles/new";
import { blocks, inMore, issueText } from "./issues";
import { quickProfiles } from "./keys";
import { liveStatus } from "./live";
import { gaps, real } from "./preview";
import { findVariables } from "./variables";

describe("liveStatus", () => {
  const live = { rendered: {}, connection: { type: "connected" }, refused: null, confirmed: true } as State;
  it("says live only if Discord confirmed it", () => {
    expect(liveStatus(live)).toBe("live");
    expect(liveStatus({ ...live, confirmed: false })).toBe("sending");
    expect(liveStatus({ ...live, refused: "no" })).toBe("refused");
    expect(liveStatus({ ...live, rendered: null })).toBeNull();
  });
  it("never says live without a connection, whatever was confirmed before", () => {
    for (const type of ["noAppId", "searching", "connecting", "signedOut", "appIdRefused", "outdated"] as const)
      expect(liveStatus({ ...live, connection: { type } }), type).toMatch(/^(waiting|notConnected)$/);
  });
});

describe("keys", () => {
  const all = ["a", "b", "c", "d", "e"].map((id) => ({ id, favorite: id === "d" }) as Profile);
  const keys = (count: number, ...keep: string[]) => quickProfiles(all, count, keep).map((x) => `${x.profile.id}${x.at + 1}`).join(" ");
  it("puts favourites first", () => expect(keys(5)).toBe("d1 a2 b3 c4 e5"));
  it("keeps the number of a profile, whatever is open and however wide the window is", () => {
    expect(keys(3)).toBe("d1 a2 b3");
    expect(keys(3, "e")).toBe("d1 a2 e5");
    expect(keys(3, "e", "b")).toBe("d1 b3 e5");
    expect(keys(2, "e", "c")).toBe("c4 e5");
  });
});

describe("issues", () => {
  const issue = (field: string, code: Issue["code"], severity: Issue["severity"] = "error"): Issue => ({ field, code, severity, detail: "128" });
  it("lets a text go live that is only cut, and nothing that would be left out", () => {
    expect(blocks(issue("details", "tooLong"))).toBe(false);
    expect(blocks(issue("large.src", "tooLong"))).toBe(true);
    expect(blocks(issue("buttons.0.label", "tooLong"))).toBe(true);
    expect(blocks(issue("large.url", "badUrl"))).toBe(true);
    expect(issueText(issue("details", "tooLong"))).not.toBe(issueText(issue("large.src", "tooLong")));
  });
  it("knows what is behind More options", () => {
    expect(["appId", "detailsUrl", "large.url", "name", "buttons.0.url", "large.src"].filter(inMore)).toEqual(["appId", "detailsUrl", "large.url"]);
  });
  it("says nothing about a new, empty button", () => {
    const activity = { ...EMPTY_ACTIVITY, buttons: [{ label: "", url: " " }, { label: "Site", url: "" }] };
    expect(real(issue("buttons.0.label", "missingLabel"), activity)).toBe(false);
    expect(real(issue("buttons.1.url", "missingUrl"), activity)).toBe(true);
    expect(real(issue("name", "tooLong"), activity)).toBe(true);
  });
  it("reports a missing value only where a gap would be left", () => {
    const activity = { ...EMPTY_ACTIVITY, details: "On {project|something}", state: "{track}" };
    expect(gaps(activity, ["project", "track"], {})).toEqual(["track"]);
    expect(gaps(activity, ["project", "track"], { track: "a song" })).toEqual([]);
  });
});

it("finds the variable that is meant first", () => {
  const all = (["elapsed", "application", "date", "time", "track", "artist"] as const).map((name) => ({ name }));
  expect(findVariables(all, "tim")[0]).toEqual({ name: "time" });
  expect(findVariables(all, "{time}")[0]).toEqual({ name: "time" });
  expect(findVariables(all, "tra")[0]).toEqual({ name: "track" });
  expect(findVariables(all, "")).toHaveLength(6);
  expect(findVariables(all, "zzz")).toEqual([]);
});
