/**
 * Collects what pages report and passes one report on to the engine.
 *
 * The browser may stop this script at any time. It is kept alive by the connection to the
 * bridge, so nothing is lost while there is something to report. All listeners are added at the
 * top level, because that is how the browser knows when to start it again.
 */

import { Pacer } from "../../shared/report.ts";
import { api } from "./api.ts";
import { Bridge, type NativePort } from "./bridge.ts";
import { isPrivate, patternsOf, siteOf, siteOfPattern } from "./hosts.ts";
import type { Command, Page, Report, Status } from "./protocol.ts";
import { makeReport, sameReport, type OpenPage } from "./report.ts";

const SCRIPT = "page";
const RETRY = "retry";
/** Minutes until a missing application is looked for again. The pause grows up to this. */
const LONGEST_RETRY = 60;

let sites: string[] = [];
let paused = false;
const pages = new Map<number, OpenPage>();
const pagePorts = new Map<number, chrome.runtime.Port>();
let order = 0;
let front: number | undefined;
let popup: chrome.runtime.Port | undefined;
let sent: Report | undefined;
/** Failed starts of the bridge in a row. */
let attempts = 0;

const bridge = new Bridge(
  (host) => api.runtime.connectNative(host) as NativePort,
  (port: { error?: { message?: string } } | undefined) => port?.error?.message ?? api.runtime.lastError?.message,
  bridgeChanged,
);
const pacer = new Pacer<Report>(
  () => makeReport({ pages, front, sites, policy: bridge.policy, paused }),
  (report) => {
    bridge.send(report);
    sent = report;
    tellPopup();
  },
  sameReport,
);

// ---- start ----

const ready = (async () => {
  const stored = await api.storage.local.get({ sites: [], paused: false });
  sites = Array.isArray(stored.sites) ? stored.sites.filter((s) => typeof s === "string") : [];
  paused = stored.paused === true;
  await syncScripts();
  const session = await api.storage.session.get({ attempts: 0, notBefore: 0 });
  attempts = Number(session.attempts);
  if (Date.now() >= Number(session.notBefore)) connect();
})();

const nothing = () => {};
api.runtime.onStartup.addListener(nothing);
// Pages that were open before this version have no script, or an old one.
api.runtime.onInstalled.addListener(() => void ready.then(() => Promise.all(sites.map(addToOpenPages))));
api.alarms.onAlarm.addListener((alarm) => void (alarm.name === RETRY && ready.then(connect)));
// Firefox closes the popup when it asks for a permission, and permissions can be removed in the
// browser's settings. So these events decide, not the popup.
api.permissions.onAdded.addListener((p) => void ready.then(() => permissionsAdded(p.origins ?? [])));
api.permissions.onRemoved.addListener(() => void ready.then(dropForbiddenSites));

api.runtime.onConnect.addListener((port) => {
  if (port.sender?.id !== api.runtime.id) return;
  if (port.name === "popup" && !port.sender.tab?.incognito) popupOpened(port);
  if (port.name === "page") pageOpened(port);
});

// ---- the engine ----

function connect(): void {
  if (popup || (sites.length > 0 && !paused)) bridge.open(browserName());
  else {
    void api.alarms.clear(RETRY);
    bridge.close();
  }
}

function browserName(): string {
  const { userAgent, userAgentData, brave } = navigator as Navigator & {
    userAgentData?: { brands: { brand: string }[] };
    brave?: unknown;
  };
  if (brave) return "Brave";
  if (userAgent.includes("Firefox/")) return "Firefox";
  // One of the names is always nonsense on purpose, such as `Not_A Brand`.
  const names = userAgentData?.brands.map((b) => b.brand).filter((b) => b !== "Chromium" && !/not.*brand/i.test(b));
  return names?.[0] ?? "Chromium";
}

function bridgeChanged(): void {
  const { state } = bridge;
  if (state === "missing" || state === "forbidden" || state === "failed") {
    const minutes = Math.min(2 ** attempts++, LONGEST_RETRY);
    void api.storage.session.set({ attempts, notBefore: Date.now() + minutes * 60_000 });
    void api.alarms.create(RETRY, { delayInMinutes: minutes });
  }
  if (state === "connected") {
    attempts = 0;
    void api.alarms.clear(RETRY);
    void api.storage.session.remove(["attempts", "notBefore"]);
    askPages();
  } else {
    sent = undefined;
  }
  // The engine forgets a report when the policy changes, so it is sent again.
  pacer.forget();
  pacer.poke();
  watchFront();
  tellPopup();
}

// ---- pages ----

function pageOpened(port: chrome.runtime.Port): void {
  const { tab, url, frameId } = port.sender ?? {};
  // The browser says where a message comes from. The page is not asked.
  const site = siteOf(url);
  if (tab?.id === undefined || tab.incognito || frameId !== 0 || !site) return port.disconnect();
  const id = tab.id;
  pagePorts.set(id, port);
  port.onMessage.addListener((page: Page) => {
    if (pagePorts.get(id) !== port) return;
    pages.set(id, { ...page, site, order: ++order });
    watchFront();
    pacer.poke();
  });
  port.onDisconnect.addListener(() => {
    void api.runtime.lastError;
    if (pagePorts.get(id) === port) forgetPage(id);
  });
  void ready.then(() => !sites.includes(site) && stopPages(site));
}

function forgetPage(id: number): void {
  pagePorts.delete(id);
  pages.delete(id);
  watchFront();
  pacer.poke();
}

function stopPages(site: string): void {
  for (const [id, port] of pagePorts) {
    if (siteOf(port.sender?.url) !== site) continue;
    port.postMessage({ type: "stop" });
    forgetPage(id);
  }
}

/** Ask scripts to say again what they see, after this script was asleep. */
async function askPages(): Promise<void> {
  if (!sites.length) return;
  for (const { id } of await api.tabs.query({ url: sites.flatMap(patternsOf) })) {
    if (id !== undefined && !pages.has(id)) api.tabs.sendMessage(id, { type: "report" }).catch(nothing);
  }
}

// ---- the tab in front ----

let watching = false;

/** Tab changes matter only while a page is open that may be reported. */
function watchFront(): void {
  const needed = pages.size > 0 && bridge.policy.enabled;
  if (needed) void findFront();
  if (needed === watching) return;
  watching = needed;
  const change = needed ? "addListener" : "removeListener";
  api.tabs.onActivated[change](findFront);
  api.windows.onFocusChanged[change](findFront);
}

async function findFront(): Promise<void> {
  const [[tab], focused] = await Promise.all([
    api.tabs.query({ active: true, lastFocusedWindow: true }),
    api.windows.getLastFocused().then((w) => w.focused, () => false),
  ]);
  // The open popup takes the focus from the page the user is looking at.
  const found = focused || popup ? tab?.id : undefined;
  if (found === front) return;
  front = found;
  pacer.poke();
}

// ---- sites ----

async function syncScripts(): Promise<void> {
  const script = { id: SCRIPT, js: ["content.js"], matches: sites.flatMap(patternsOf), persistAcrossSessions: true };
  const [old] = await api.scripting.getRegisteredContentScripts({ ids: [SCRIPT] });
  if (!sites.length) return old && api.scripting.unregisterContentScripts({ ids: [SCRIPT] });
  if (!old) return api.scripting.registerContentScripts([script]);
  if (String(old.matches) !== String(script.matches)) await api.scripting.updateContentScripts([script]);
}

async function addToOpenPages(site: string): Promise<void> {
  for (const { id } of await api.tabs.query({ url: patternsOf(site) })) {
    if (id !== undefined) api.scripting.executeScript({ target: { tabId: id }, files: ["content.js"] }).catch(nothing);
  }
}

async function setSites(list: string[]): Promise<void> {
  sites = [...new Set(list)].sort();
  await api.storage.local.set({ sites });
  await syncScripts();
  connect();
  pacer.poke();
  tellPopup();
}

async function switchOn(site: string): Promise<void> {
  if (sites.includes(site) || isPrivate(site)) return;
  if (!(await api.permissions.contains({ origins: patternsOf(site) }))) return;
  await setSites([...sites, site]);
  await addToOpenPages(site);
}

async function switchOff(site: string): Promise<void> {
  stopPages(site);
  await setSites(sites.filter((s) => s !== site));
  await api.permissions.remove({ origins: patternsOf(site) }).catch(nothing);
}

async function permissionsAdded(origins: string[]): Promise<void> {
  for (const site of new Set(origins.map(siteOfPattern))) if (site) await switchOn(site);
}

async function dropForbiddenSites(): Promise<void> {
  const allowed = await Promise.all(sites.map((s) => api.permissions.contains({ origins: patternsOf(s) })));
  const gone = sites.filter((_, i) => !allowed[i]);
  if (!gone.length) return;
  gone.forEach(stopPages);
  await setSites(sites.filter((s) => !gone.includes(s)));
}

// ---- popup ----

function popupOpened(port: chrome.runtime.Port): void {
  popup = port;
  port.onMessage.addListener((command: Command) => void ready.then(() => run(command)));
  port.onDisconnect.addListener(() => {
    if (popup !== port) return;
    popup = undefined;
    connect();
    if (watching) void findFront();
  });
  void ready.then(() => {
    // Looking is a good moment to try again.
    attempts = 0;
    connect();
    if (watching) void findFront();
    tellPopup();
  });
}

async function run(command: Command): Promise<void> {
  if (command.type === "site") return command.on ? switchOn(command.site) : switchOff(command.site);
  paused = command.on;
  await api.storage.local.set({ paused });
  connect();
  pacer.poke();
  tellPopup();
}

function tellPopup(): void {
  const status: Status = { link: bridge.state, policy: bridge.policy, paused, sites, sent: sent?.active ? sent : undefined };
  popup?.postMessage(status);
}
