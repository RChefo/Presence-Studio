import { Channel, invoke } from "@tauri-apps/api/core";
import { useEffect, useState, useSyncExternalStore } from "react";
import { inApp } from "@/engine/transport";
import { type Crop, area, draw } from "./crop";

/**
 * Pictures from the computer. Discord only shows pictures that are on the internet, so a finished
 * picture goes to a free picture host, and the profile keeps its address. A chosen picture first
 * stays here, with an address that starts with `local:`. Nothing leaves the computer before
 * `reuse`, and that refuses a host that the user has not agreed to.
 */

export type Host = "img402" | "pixhost";
/** Pixhost makes embedded pictures stand still, and only adults may use it. It can delete, img402 cannot. */
export const HOSTS: Record<Host, { name: string; site: string; terms: string; deletes: boolean; moves: boolean }> = {
  img402: { name: "img402.dev", site: "https://img402.dev", terms: "https://img402.dev/terms", deletes: false, moves: true },
  pixhost: { name: "Pixhost", site: "https://pixhost.to", terms: "https://pixhost.to/tos", deletes: true, moves: false },
};

/** A picture that was chosen or uploaded. `thumb` is a small copy on this computer, as a data address. */
export interface Picture {
  id: string;
  url: string;
  host: Host;
  animated: boolean;
  addedMs: number;
  bytes: number;
  thumb: string;
  canDelete: boolean;
  /** Addresses it had before its host lost it. */
  was: string[];
}
export interface Pictures {
  /** Where new pictures go. */
  host: Host;
  agreed: Host[];
  /** The newest first. */
  items: Picture[];
}

export type Step = { step: "preparing" } | { step: "sending"; part: number } | { step: "checking" };
/** offline: no answer. busy: too many today. refused: the host did not take it. broken: it took it, but does not show it. */
export type UploadProblem = "offline" | "busy" | "refused" | "broken" | "tooLarge" | "cancelled";
export class UploadError extends Error {
  constructor(readonly problem: UploadProblem) {
    super(problem);
  }
}
const PROBLEMS: readonly string[] = ["offline", "busy", "refused", "broken", "tooLarge", "cancelled"] satisfies UploadProblem[];
const asError = (e: unknown) => {
  const text = e instanceof Error ? e.message : String(e);
  return new UploadError(PROBLEMS.includes(text) ? (text as UploadProblem) : "refused");
};

/** The finished square, still only on this computer. */
export interface Ready {
  data: Blob;
  animated: boolean;
  side: number;
  thumb: string;
}

/** img402 keeps pictures up to 1 MB for good and larger ones for 30 days. */
export const MAX_BYTES = 950_000;
const LARGEST = 1024;
/** Lossless up to here. Photos become much smaller as JPEG without a visible difference. */
const LOSSLESS_BYTES = 400_000;

/* The store. The window's own program keeps it in a file beside the profiles. */
let model: Pictures = { host: "img402", agreed: [], items: [] };
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const show = (next: Pictures) => {
  model = next;
  for (const l of listeners) l();
};
const load = () => (loaded ??= backend.list().then(show, () => { loaded = null; }));
const subscribe = (l: () => void) => {
  listeners.add(l);
  void load();
  return () => void listeners.delete(l);
};
/** Uploaded pictures and the chosen host. Loads by itself the first time. */
export const usePictures = () => useSyncExternalStore(subscribe, () => model);
export const uploadedAs = (url: string) => model.items.find((p) => p.url === url || p.was.includes(url));

/** Reads the list again, for example after everything was deleted. */
export async function readPictures() {
  show(await backend.list());
  return model;
}

/** Not uploaded yet. Only a draft may have such an address. */
export const isLocal = (src: string) => src.startsWith("local:");

/* The finished files themselves, for the preview. The small copy is there at once. */
const files = new Map<string, string>();
/** What an `img` can show for a picture that is only on this computer. Null for any other address. */
export function useLocalPicture(src: string | null | undefined): string | null {
  const { items } = usePictures();
  const item = src && isLocal(src) ? items.find((p) => p.url === src || p.was.includes(src)) : undefined;
  const id = item?.id;
  const [, update] = useState({});
  useEffect(() => {
    if (!id || files.has(id)) return;
    let on = true;
    backend.file(id).then((data) => {
      if (!files.has(id)) files.set(id, URL.createObjectURL(data));
      if (on) update({});
    }, () => {});
    return () => void (on = false);
  }, [id]);
  return item ? files.get(item.id) ?? item.thumb : null;
}

/** The user picked this host and agreed that pictures there are public. */
export const chooseHost = async (host: Host) => show(await backend.host(host));

/** Animated, or why the movement would be lost. Reads the file and nothing else. */
export async function movement(file: Blob): Promise<"still" | "moves" | "stops"> {
  const b = new Uint8Array(await file.arrayBuffer());
  const text = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  if (text(0, 3) === "GIF") return gifFrames(b) > 1 ? "moves" : "still";
  if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP" && text(12, 4) === "VP8X") return b[20]! & 2 ? "stops" : "still";
  if (text(1, 3) === "PNG") return text(0, Math.min(b.length, 4096)).includes("acTL") ? "stops" : "still";
  return "still";
}

/** Counts up to two frames. */
export function gifFrames(b: Uint8Array): number {
  const table = (flags: number) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  let at = 13 + table(b[10] ?? 0);
  let frames = 0;
  const skip = () => {
    while (at < b.length && b[at]) at += b[at]! + 1;
    at++;
  };
  while (at < b.length && frames < 2) {
    if (b[at] === 0x21) at += 2;
    else if (b[at] === 0x2c) {
      frames++;
      at += 10;
      at += table(b[at - 1] ?? 0) + 1;
    } else break;
    skip();
  }
  return frames;
}

/**
 * Cuts the square out and makes it small enough, on this computer. Drawing it anew leaves behind
 * everything else a file can contain, such as the place where a photo was taken.
 */
export async function prepare(file: Blob, picture: ImageBitmap, crop: Crop, animated: boolean): Promise<Ready> {
  const { left, top, side } = area(picture, crop);
  const thumb = paint(picture, crop, 96).toDataURL("image/png");
  if (animated) {
    const data = await backend.gif(file, { left, top, side }).catch((e: unknown) => { throw asError(e); });
    return { data, animated, side: Math.round(side), thumb };
  }
  for (let size = Math.max(1, Math.round(Math.min(side, LARGEST))); ; size = Math.round(size * 0.75)) {
    const canvas = paint(picture, crop, size);
    const png = await encode(canvas, "image/png");
    if (png.size <= LOSSLESS_BYTES) return { data: png, animated, side: size, thumb };
    if (isOpaque(canvas)) {
      const jpeg = await encode(canvas, "image/jpeg", 0.92);
      if (jpeg.size <= MAX_BYTES) return { data: jpeg, animated, side: size, thumb };
    } else {
      // Not every system can write WebP. It then answers with a PNG.
      const webp = await encode(canvas, "image/webp", 0.92);
      if (webp.size <= MAX_BYTES) return { data: webp, animated, side: size, thumb };
    }
  }
}

function paint(picture: ImageBitmap, crop: Crop, side: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  draw(canvas, picture, crop);
  return canvas;
}
const encode = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new UploadError("tooLarge"))), type, quality));
function isOpaque(canvas: HTMLCanvasElement) {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return false;
  return true;
}

/** Keeps it on this computer, for a draft. */
export async function keepPicture(ready: Ready): Promise<Picture> {
  const kept = await backend.keep(ready).catch((e: unknown) => { throw asError(e); });
  files.set(kept.id, URL.createObjectURL(ready.data));
  show(await backend.list());
  return kept;
}

/** Forgets pictures that were chosen and never applied, except the ones in use. */
export async function tidyPictures(used: string[]) {
  await backend.tidy(used);
  show(await backend.list());
  for (const [id, url] of files)
    if (!model.items.some((p) => p.id === id)) {
      files.delete(id);
      URL.revokeObjectURL(url);
    }
}

/**
 * Sends a picture that is only here to the chosen host, and checks that its address works. One that
 * is already there is not sent twice, unless the host lost it.
 */
export async function reuse(id: string, onStep: (step: Step) => void, signal?: AbortSignal): Promise<Picture> {
  return run((step) => backend.again(id, step), onStep, signal);
}

async function run(work: (step: (s: Step) => void) => Promise<Picture>, onStep: (step: Step) => void, signal?: AbortSignal) {
  if (signal?.aborted) throw new UploadError("cancelled");
  let stop: () => void = () => {};
  const cancelled = new Promise<never>((_, fail) => {
    stop = () => {
      void backend.cancel();
      fail(new UploadError("cancelled"));
    };
    signal?.addEventListener("abort", stop, { once: true });
  });
  try {
    const done = await Promise.race([work((s) => { if (!signal?.aborted) onStep(s); }), cancelled]);
    show(await backend.list());
    return done;
  } catch (e) {
    throw e instanceof UploadError ? e : asError(e);
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

/** Deletes it at the host if that is possible, and here in any case. Fails, and keeps it, if the host does not answer. */
export async function removePicture(id: string): Promise<void> {
  await backend.remove(id).catch((e: unknown) => { throw asError(e); });
  show(await backend.list());
}

interface Backend {
  list(): Promise<Pictures>;
  host(host: Host): Promise<Pictures>;
  gif(file: Blob, square: { left: number; top: number; side: number }): Promise<Blob>;
  keep(ready: Ready): Promise<Picture>;
  file(id: string): Promise<Blob>;
  tidy(used: string[]): Promise<void>;
  again(id: string, step: (s: Step) => void): Promise<Picture>;
  cancel(): Promise<void>;
  remove(id: string): Promise<void>;
}

const base64 = async (data: Blob) => {
  const url = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(data);
  });
  return url.slice(url.indexOf(",") + 1);
};
const channel = (step: (s: Step) => void) => {
  const c = new Channel<Step>();
  c.onmessage = step;
  return c;
};

const app: Backend = {
  list: () => invoke("pictures"),
  host: (host) => invoke("pictures_host", { host }),
  gif: async (file, { left, top, side }) => {
    const bytes = await invoke<ArrayBuffer>("picture_gif", await file.arrayBuffer(), { headers: { square: [left, top, side].map(Math.round).join(" ") } });
    return new Blob([bytes], { type: "image/gif" });
  },
  keep: async (r) => invoke("picture_keep", { data: await base64(r.data), animated: r.animated, thumb: r.thumb }),
  file: async (id) => new Blob([await invoke<ArrayBuffer>("picture_file", { id })]),
  tidy: (used) => invoke("pictures_tidy", { used }),
  again: (id, step) => invoke("picture_again", { id, step: channel(step) }),
  cancel: () => invoke("picture_cancel"),
  remove: (id) => invoke("picture_remove", { id }),
};

/** In a plain browser, for development and tests: nothing is sent. `window.pictureTest` decides what happens. */
interface Test { fail?: UploadProblem; ms?: number; agreed?: Host[]; /** The host lost every picture, so each one gets a new address. */ lost?: boolean }
const fake = (): Backend => {
  let store: Pictures = { host: "img402", agreed: [], items: [] };
  const test = () => (window as { pictureTest?: Test }).pictureTest ?? {};
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const send = async (step: (s: Step) => void) => {
    const { fail, ms = 600 } = test();
    for (let i = 0; i <= 10; i++) step({ step: "sending", part: i / 10 }), await wait(ms / 12);
    if (fail) throw new UploadError(fail);
    step({ step: "checking" });
    await wait(ms / 6);
  };
  let made = 0;
  return {
    list: async () => ({ ...store, agreed: test().agreed ?? store.agreed }),
    host: async (host) => (store = { ...store, host, agreed: [...new Set([...store.agreed, host])] }),
    gif: async (file) => file,
    keep: async (r) => {
      const id = `kept-${++made}`;
      const item: Picture = { id, url: `local:${id}`, host: store.host, animated: r.animated, addedMs: Date.now(), bytes: r.data.size, thumb: r.thumb, canDelete: false, was: [] };
      store = { ...store, items: [item, ...store.items] };
      return item;
    },
    file: async () => { throw new UploadError("broken"); },
    tidy: async (used) => { store = { ...store, items: store.items.filter((p) => !isLocal(p.url) || used.includes(p.url)) }; },
    again: async (id, step) => {
      await send(step);
      const item = store.items.find((p) => p.id === id)!;
      const local = isLocal(item.url);
      if (!local && !test().lost) return item;
      const name = `test-${store.items.filter((p) => !isLocal(p.url)).length + 1}`;
      const moved: Picture = { ...item, host: store.host, canDelete: HOSTS[store.host].deletes, was: [...item.was, item.url],
        ...(local ? { id: name, url: `https://pictures.example/${name}.png` } : { url: item.url.replace(/(-again)?\.png$/, "-again.png") }) };
      store = { ...store, items: store.items.map((p) => (p === item ? moved : p)) };
      return moved;
    },
    cancel: async () => {},
    remove: async (id) => {
      if (test().fail) throw new UploadError(test().fail!);
      store = { ...store, items: store.items.filter((p) => p.id !== id) };
    },
  };
};
const backend: Backend = inApp ? app : fake();
