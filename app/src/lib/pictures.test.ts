import { expect, test } from "vitest";
import { chooseHost, gifFrames, isLocal, keepPicture, movement, reuse, type Step, tidyPictures, uploadedAs, UploadError } from "./pictures";

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

/** A GIF of 1 x 1 with a table of two colours, a comment and this many frames. */
const gif = (frames: number, local = false) =>
  bytes(
    "GIF89a", [1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255], [0x21, 0xfe, 3], "a,!", [0],
    ...Array.from({ length: frames }, () => [
      0x21, 0xf9, 4, 0, 10, 0, 0, 0,
      0x2c, 0, 0, 0, 0, 1, 0, 1, 0, ...(local ? [0x80, 0x2c, 0x2c, 0x2c, 0x21, 0x21, 0x21] : [0]), 2, 2, 0x44, 1, 0,
    ]),
    [0x3b],
  );

test("tells a moving GIF from a still one", async () => {
  for (const local of [false, true]) {
    expect(gifFrames(gif(1, local))).toBe(1);
    expect(gifFrames(gif(3, local))).toBe(2);
  }
  expect(gifFrames(gif(2).subarray(0, 30))).toBeLessThan(2);
  expect(gifFrames(new Uint8Array())).toBe(0);
  expect(await movement(new Blob([gif(2)]))).toBe("moves");
  expect(await movement(new Blob([gif(1)]))).toBe("still");
});

test("notices movement that would be lost", async () => {
  const webp = (flags: number) => new Blob([bytes("RIFF", [0, 0, 0, 0], "WEBPVP8X", [10, 0, 0, 0, flags, 0, 0, 0])]);
  expect(await movement(webp(2))).toBe("stops");
  expect(await movement(webp(16))).toBe("still");
  expect(await movement(new Blob([bytes([0x89], "PNG", [0, 0, 0, 0], "acTL")]))).toBe("stops");
  expect(await movement(new Blob([bytes([0x89], "PNG", [0, 0, 0, 0], "IDAT")]))).toBe("still");
  expect(await movement(new Blob(["hello"]))).toBe("still");
});

const ready = { data: new Blob(["x"]), animated: false, side: 1, thumb: "" };

test("an upload says how far it is, and can be cancelled", async () => {
  Object.assign(globalThis, { window: { pictureTest: { ms: 30 } } });
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => {};
  await chooseHost("img402");
  const steps: Step[] = [];
  const kept = await keepPicture(ready);
  expect(isLocal(kept.url)).toBe(true);
  const done = await reuse(kept.id, (s) => steps.push(s));
  expect(steps.at(-1)).toEqual({ step: "checking" });
  expect(isLocal(done.url)).toBe(false);
  // An undo step may still have the address from before.
  expect(uploadedAs(kept.url)?.url).toBe(done.url);
  expect((await reuse(done.id, () => {})).url).toBe(done.url);

  const stop = new AbortController();
  const next = await keepPicture(ready);
  const work = reuse(next.id, () => stop.abort(), stop.signal);
  await expect(work).rejects.toMatchObject({ problem: "cancelled" });
  await expect(reuse(next.id, () => {}, stop.signal)).rejects.toBeInstanceOf(UploadError);
  expect(uploadedAs(next.url)?.url).toBe(next.url);

  await tidyPictures([]);
  expect(uploadedAs(next.url)).toBeUndefined();
  expect(uploadedAs(done.url)?.id).toBe(done.id);
});
