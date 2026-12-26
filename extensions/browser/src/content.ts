/** Runs only on sites the user switched on. Reads the title and what plays, and nothing else. */

import { api } from "./api.ts";
import { siteOf } from "./hosts.ts";
import { readMedia } from "./media.ts";
import type { Page } from "./protocol.ts";
import { samePlayback } from "./report.ts";
import { describe, siteEntry } from "./sites.ts";

const MEDIA_EVENTS = ["durationchange", "emptied", "ended", "pause", "playing", "ratechange", "seeked", "volumechange"];
/** Titles and media change in small steps. */
const SETTLE_MS = 200;
/** Pages often name a track shortly after it started, and nothing tells us when they do. */
const LATE_MS = 1500;

function read(site: string): Page {
  const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[property="${name}"], meta[name="${name}"]`)?.content;
  const { pathname, search } = location;
  const named = describe({
    site,
    path: pathname,
    query: search,
    title: document.title,
    name: meta("og:site_name") ?? meta("application-name"),
  });
  const advert = siteEntry(site)?.advert;
  if (advert && document.querySelector(advert)) return named;
  const media = readMedia(document.querySelectorAll<HTMLMediaElement>("video, audio"), navigator.mediaSession, Date.now());
  return media ? { ...named, media } : named;
}

function start(site: string): () => void {
  let port: chrome.runtime.Port | undefined;
  let last: Page | undefined;
  let timers: ReturnType<typeof setTimeout>[] = [];
  const ending = new AbortController();
  const { signal } = ending;

  const stop = () => {
    ending.abort();
    observer.disconnect();
    timers.forEach(clearTimeout);
    port?.disconnect();
    port = undefined;
  };

  const send = (page: Page) => {
    // After an update of the extension, this old script is cut off from it.
    if (!api.runtime?.id) return stop();
    if (!port) {
      const opened = api.runtime.connect({ name: "page" });
      opened.onMessage.addListener((m: { type?: string }) => m.type === "stop" && stop());
      // The background sleeps while nothing may be sent, and has forgotten this page then. Any
      // change on the page wakes it, also one that gives the same report.
      opened.onDisconnect.addListener(() => port === opened && (port = last = undefined));
      port = opened;
    }
    port.postMessage(page);
  };

  const update = (force = false) => {
    if (signal.aborted) return;
    const page = read(site);
    const rest = ({ media, ...others }: Page) => JSON.stringify([others, { ...media, playback: undefined }]);
    const same = last && rest(last) === rest(page) && samePlayback(last.media?.playback, page.media?.playback);
    if (same && !force) return;
    last = page;
    send(page);
  };

  const soon = (...delays: number[]) => {
    timers.forEach(clearTimeout);
    timers = delays.map((ms) => setTimeout(update, ms));
  };

  // Media events do not bubble, but they can be caught on the way down.
  for (const name of MEDIA_EVENTS) document.addEventListener(name, () => soon(SETTLE_MS, LATE_MS), { capture: true, signal });
  addEventListener("popstate", () => soon(SETTLE_MS), { signal });
  // Back from the browser's memory: the connection was closed when the page left.
  addEventListener("pageshow", (e) => e.persisted && update(true), { signal });
  const observer = new MutationObserver(() => soon(SETTLE_MS, LATE_MS));
  observer.observe(document.head ?? document.documentElement, { childList: true, subtree: true, characterData: true });
  api.runtime.onMessage.addListener((m: { type?: string }) => {
    if (m.type === "report") update(true);
  });
  update();
  return stop;
}

// The script may be added twice, for example after an update. The new one takes over.
const scope = globalThis as { presenceStudioStop?: () => void };
scope.presenceStudioStop?.();
const site = siteOf(location.href);
if (site) scope.presenceStudioStop = start(site);
