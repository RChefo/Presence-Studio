import { expect, it } from "vitest";
import { parseNotes } from "./notes";

it("reads what GitHub writes into release notes", () => {
  const blocks = parseNotes("<!-- made by a tool -->\n## What's Changed\r\n* Faster **start** by @someone in https://example.com/1\n  and `less` memory\n- Two\n\nThank you.\nAll of you.\n\n---\n**Full Changelog**: https://example.com");
  expect(blocks.map((b) => b.type)).toEqual(["heading", "list", "text", "text"]);
  expect(blocks[1]).toMatchObject({ items: [[{ text: "Faster " }, { type: "strong", text: "start" }, {}, { text: " and " }, { type: "code", text: "less" }, {}], [{ text: "Two" }]] });
  expect(blocks[2]).toMatchObject({ pieces: [{ text: "Thank you." }, { text: " All of you." }] });
});

it("leaves only text of links, pictures and HTML", () => {
  const text = JSON.stringify(parseNotes('[here](javascript:alert(1)) ![logo](https://x/y.png) <img src=x onerror="a()"> <b>bold</b>'));
  expect(text).not.toMatch(/javascript|https|onerror|<b>/);
  expect(text).toMatch(/here.*logo.*bold/);
});

it("copes with nothing", () => expect(parseNotes("")).toEqual([]));
