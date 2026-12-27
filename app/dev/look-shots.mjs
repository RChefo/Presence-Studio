// What dev/look.mjs photographs. Everything in it is made up.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const none = { appId: "", kind: "playing", name: "", details: "", detailsUrl: "", state: "", stateUrl: "", display: "name", large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [], timer: { type: "none" }, party: null };
const art = (name, text = "") => ({ src: `https://cdn.jsdelivr.net/gh/RChefo/Presence-Studio@art-1/art/${name}.png`, text, url: "" });
const web = (name) => ({ src: `https://pictures.example/${name}.png`, text: "", url: "" });
export const PROFILES = [
  ["Coding", "coding", { name: "Atlas", details: "Refactoring the parser", state: "Two tests to go", large: art("coding", "Four peaks at night"), timer: { type: "elapsed" }, buttons: [{ label: "View repository", url: "https://example.com/atlas" }] }],
  ["Designing", "designing", { name: "Welcome flow", details: "Onboarding, third pass", state: "Moving one line for an hour", large: art("designing"), buttons: [{ label: "Portfolio", url: "https://example.com" }] }],
  ["Studying", "studying", { name: "Exam prep", details: "Linear algebra, chapter 6", state: "Back at 18:00", timer: { type: "countdown", minutes: 45 }, large: art("studying") }],
  ["Gaming", "gaming", { name: "Moss & Ember", details: "The Drowned Library", large: art("gaming"), party: { size: 2, max: 4 } }],
  ["Music", "music", { kind: "listening", name: "Longwave", details: "Slow Tide", state: "Paper Harbour", large: web("album"), small: art("music") }],
  ["Streaming", "streaming", { kind: "watching", name: "mara, live", details: "Building a keyboard from scratch", large: art("streaming") }],
  ["No picture", "star", { name: "Thinking", details: "About lunch" }],
  ["Broken picture", "rocket", { name: "Night build", details: "Waiting for the last test", large: web("missing") }],
  ["Everything", "custom", { name: "A game with a very long name that never ends", details: "صباح الخير، نص عربي طويل يمتد إلى نهاية السطر ثم يُقص", state: "The second line is also far too long for the card", large: art("custom", "Hover text"), small: art("reading"), timer: { type: "elapsed" }, party: { size: 3, max: 12 }, buttons: [{ label: "The first button", url: "https://example.com" }, { label: "And the second one", url: "https://example.com" }] }],
];

/** Pictures that stand for ones from the web. */
const route = async (page) => {
  const file = join(import.meta.dirname, "look-album.png");
  await page.route("https://pictures.example/**", (r) => (r.request().url().includes("missing") ? r.fulfill({ status: 404 }) : r.fulfill({ body: readFileSync(file), contentType: "image/png" })));
};

export async function fill(page, connected = true) {
  await route(page);
  await page.evaluate(
    async ({ profiles, none }) => {
      const { call } = window.studio;
      await call("erase");
      await call("updateFound", { update: null });
      localStorage.clear();
      const { settings } = await call("load");
      await call("setSettings", { settings: { ...settings, onboarded: true, appId: "", detection: { ...settings.detection, enabled: true }, updates: { ...settings.updates, automatic: false } } });
      const ids = {};
      for (const [name, icon, a] of profiles)
        ids[name] = (await call("saveProfile", { profile: { id: "", name, icon, color: "teal", category: "", favorite: name === "Coding", shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0, activity: { ...none, ...a } } })).id;
      const open = { hideName: false, hideDetails: false };
      await call("setApps", { apps: [
        { id: "vscode", name: "Visual Studio Code", keys: [], profile: ids.Coding, ignored: false, privacy: open },
        { id: "figma", name: "Figma", keys: [], profile: ids.Designing, ignored: false, privacy: { ...open, hideDetails: true } },
        { id: "custom:keepass.exe", name: "KeePass", keys: ["keepass.exe"], profile: null, ignored: true, privacy: open },
      ] });
      const rule = { id: "", name: "", enabled: true, trigger: null, join: "all", conditions: [], delayS: 0, cooldownS: 0 };
      await call("setRules", { rules: [
        { ...rule, conditions: [{ type: "timeBetween", from: 540, to: 1020, days: 31 }, { type: "appActive", app: "vscode" }], action: { type: "activate", profile: ids.Coding } },
        { ...rule, enabled: false, name: "Evenings", conditions: [{ type: "timeBetween", from: 1140, to: 60, days: 127 }], action: { type: "rotate", profiles: [ids.Gaming, ids.Music, ids.Studying], minutes: 20, order: "random" } },
        { ...rule, enabled: false, conditions: [{ type: "idleFor", minutes: 15 }], action: { type: "pause" } },
      ] });
      await call("activate", { id: ids.Coding, hold: { type: "untilResumed" } });
    },
    { profiles: PROFILES, none },
  );
  if (connected) await page.waitForFunction(() => window.studio.get().state.confirmed, null, { timeout: 15_000 });
}

/** Opens a profile in the studio. */
const edit = (name) => async (page) => {
  if (!name) return void (await page.waitForTimeout(500));
  await page.evaluate((name) => {
    window.studio.edit(window.studio.get().library.profiles.find((p) => p.name === name).id);
  }, name);
  await page.waitForTimeout(500);
};
const go = (to, act) => async (page) => {
  await page.evaluate((to) => window.studio.go(to), to);
  await page.waitForTimeout(400);
  await act?.(page);
};
const both = (name, act, more = {}) => ["dark", "light"].map((theme) => ({ name: `${name}-${theme}`, theme, act, ...more }));

const pane = (name, label) => async (page) => {
  await edit(name)(page);
  await page.locator(".cut-tools button", { hasText: label }).click();
};
const button = (name, label) => async (page) => {
  await edit(name)(page);
  await page.getByRole("button", { name: label, exact: true }).click();
};
const called = (method, args, back) => async (page) => {
  await page.evaluate(([m, a]) => window.studio.call(m, a), [method, args]);
  await edit("Coding")(page);
  return () => page.evaluate(([m, a]) => window.studio.call(m, a), back);
};

const click = (name) => (page) => page.getByRole("button", { name, exact: true }).first().click();
const tab = (name) => async (page) => {
  await button("Designing", "Change picture")(page);
  await page.getByRole("radio", { name }).click();
};
/* Pictures from the computer. Nothing is sent: a plain browser has a stand-in for the hosts. */
const setUp = (page, options) => page.evaluate(async (o) => {
  window.pictureTest = { agreed: ["img402"], ms: 60, ...o };
  await (await import("/src/lib/pictures.ts")).readPictures();
}, options);
const file = (name) => join(import.meta.dirname, name);
const choose = (page, name) => page.locator(".picture-library input[type=file]").setInputFiles(file(name));
const press = (page, name, where = ".picture-library") => page.locator(where).getByRole("button", { name, exact: true }).click();
/** Opens a slot of a profile with a picture, framed a little. */
const frame = (profile = "Designing", slot = "large", name = "look-photo.jpg", options = {}) => async (page) => {
  await setUp(page, options);
  await edit(profile)(page);
  await page.locator(`.cut-pair [data-slot=${slot}]`).click();
  await choose(page, name);
  await page.locator(".crop-window").waitFor();
  if (name.endsWith("jpg")) {
    await page.locator(".picture-library input[type=range]").fill("1.3");
    for (let i = 0; i < 4; i++) await page.locator(".crop-window").press("ArrowLeft");
  }
};
/** Uploads a few, so there is something in the list. */
const some = (act) => async (page) => {
  for (const [slot, name, host] of [["large", "look-photo.jpg", "img402"], ["small", "look-star.png", "pixhost"], ["large", "look-album.png", "img402"]]) {
    await frame("Designing", slot, name, { agreed: ["img402", "pixhost"] })(page);
    await page.evaluate(async (h) => (await import("/src/lib/pictures.ts")).chooseHost(h), host);
    await use(page);
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => !JSON.stringify(window.studio.get().library.profiles).includes("local:") && !document.querySelector(".cut-note[data-dirty=true]"));
  }
  await act(page);
};
const then = (...steps) => async (page) => { for (const step of steps) await step(page); };
const use = async (p) => (await press(p, "Use picture"), p.locator(".picture-library").waitFor({ state: "detached" }));
const apply = (p) => p.locator("#go-live").click();
const small = { zoom: 200, width: 760, height: 520 };
const uploads = [
  ...both("upload-crop", frame()),
  { name: "upload-badge", act: frame("Coding", "small", "look-star.png"), theme: "light" },
  { name: "upload-gif", act: frame("Gaming", "large", "look-moving.gif") },
  ...both("upload-local", then(frame(), use)),
  ...both("upload-consent", then(frame("Designing", "large", "look-photo.jpg", { agreed: [] }), use, apply)),
  { name: "upload-service", act: then(frame("Designing", "large", "look-photo.jpg", { agreed: [] }), use, apply, (p) => press(p, "Change service", ".picture-upload"), (p) => p.locator(".picture-upload").getByRole("radio", { name: "Pixhost" }).click()) },
  { name: "upload-sending", act: then(frame("Designing", "large", "look-photo.jpg", { ms: 9000 }), use, apply, (p) => p.waitForTimeout(4500)) },
  { name: "upload-failed", act: then(frame("Designing", "large", "look-photo.jpg", { fail: "offline" }), use, apply, (p) => p.locator(".picture-upload").getByRole("alert").waitFor()), theme: "light" },
  { name: "upload-two", act: then(frame("Gaming", "large", "look-moving.gif", { ms: 9000 }), use, async (p) => { await p.locator(".cut-pair [data-slot=small]").click(); await choose(p, "look-star.png"); await p.locator(".crop-window").waitFor(); }, use, apply, (p) => p.waitForTimeout(2500)) },
  { name: "upload-consent-rtl", act: then(frame("Designing", "large", "look-photo.jpg", { agreed: [] }), use, (p) => p.evaluate(() => (document.documentElement.dir = "rtl")), apply), theme: "light" },
  { name: "upload-two-ask", act: then(frame("Gaming", "large", "look-moving.gif", { agreed: [] }), use, async (p) => { await p.locator(".cut-pair [data-slot=small]").click(); await choose(p, "look-star.png"); await p.locator(".crop-window").waitFor(); }, use, apply, (p) => press(p, "Change service", ".picture-upload"), (p) => p.locator(".picture-upload").getByRole("radio", { name: "Pixhost" }).click()) },
  { name: "upload-failed-200", act: then(frame("Designing", "large", "look-photo.jpg", { fail: "offline" }), use, apply, (p) => p.locator(".picture-upload").getByRole("alert").waitFor()), ...small, theme: "light" },
  { name: "upload-recent", act: some((p) => p.locator(".cut-pair [data-slot=large]").click()) },
  { name: "upload-list", act: some(then((p) => p.locator(".cut-pair [data-slot=large]").click(), (p) => press(p, "Manage uploads"))), theme: "light" },
  { name: "upload-delete", act: some(then((p) => p.locator(".cut-pair [data-slot=large]").click(), (p) => press(p, "Manage uploads"), (p) => p.locator("[data-remove]").nth(1).click())) },
  { name: "upload-small", act: frame(), width: 760, height: 520 },
  { name: "upload-200", act: frame(), ...small, theme: "light" },
  { name: "upload-consent-200", act: then(frame("Designing", "large", "look-photo.jpg", { agreed: [] }), use, apply), ...small },
  { name: "upload-gif-still", act: then(frame("Gaming", "large", "look-moving.gif", { agreed: [] }), use, apply, (p) => press(p, "Change service", ".picture-upload"), (p) => p.locator(".picture-upload").getByRole("radio", { name: "Pixhost" }).click()), theme: "light" },
  { name: "upload-forget", act: some(then((p) => p.locator(".cut-pair [data-slot=large]").click(), (p) => press(p, "Manage uploads"), (p) => p.locator("[data-remove]").first().click())), theme: "light" },
  { name: "upload-empty", act: async (p) => { await setUp(p, {}); await edit("Coding")(p); await p.locator(".cut-pair [data-slot=large]").click(); }, theme: "light" },
  { name: "upload-settings", act: some((p) => p.evaluate(() => { window.studio.go("privacy"); }).then(() => p.waitForTimeout(400)).then(() => p.locator(".picture-settings").scrollIntoViewIfNeeded())) },
  { name: "upload-broken", act: async (p) => {
    await p.route("https://pictures.example/test-*", (r) => r.fulfill({ status: 404 }));
    await frame()(p); await use(p); await apply(p); await p.locator(".cut-repair").first().waitFor();
    return () => p.unroute("https://pictures.example/test-*");
  } },
  { name: "upload-done", act: async (p) => { await p.route("https://pictures.example/test-*", (r) => r.fulfill({ path: file("look-photo.jpg") })); await frame()(p); await use(p); await apply(p); await p.locator(".picture-upload").waitFor({ state: "detached" }); await p.waitForTimeout(1500); } },
  { name: "upload-drop-small", act: async (page) => {
    await edit("Designing")(page);
    await page.locator(".cut-stage").evaluate((el) => el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })));
  }, width: 760, height: 520 },
  { name: "upload-rtl", act: then(async (p) => p.evaluate(() => { document.documentElement.dir = "rtl"; }), frame()) },
  { name: "upload-drop", act: async (page) => {
    await edit("Designing")(page);
    await page.locator(".cut-stage").evaluate((el) => el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })));
  } },
];

/** The page as it is before there is anything in it. Puts everything back. */
const emptied = (method, key, act) => async (page) => {
  const { library } = await page.evaluate(() => window.studio.call("load"));
  if (key === "profiles") await page.evaluate(async (ids) => { for (const id of ids) await window.studio.call("deleteProfile", { id }); }, library.profiles.map((p) => p.id));
  else await page.evaluate(([m, k]) => window.studio.call(m, { [k]: [] }), [method, key]);
  await page.reload();
  await page.waitForFunction(() => window.studio?.get().status === "ready");
  await act(page);
  return () => (key === "profiles" ? undefined : page.evaluate(([m, k, v]) => window.studio.call(m, { [k]: v }), [method, key, library[key]]));
};

/** The Music template: a live value alone, one with words around it, and one that may stay empty. */
const live = (focus) => async (page) => {
  await page.evaluate(() => window.studio.go("templates"));
  await page.locator('.gallery [data-row="music"] [data-main]').click();
  await page.getByRole("button", { name: "Use template", exact: true }).click();
  await page.locator("#edit-details").fill("Listening to {track|Good music} at {time}");
  if (focus) await page.locator("#edit-name").focus();
  else await page.locator("#edit-details").blur();
};

export const SHOTS = [
  ...both("studio", edit("Designing")),
  ...both("live", edit("Coding")),
  { name: "picture-web", act: edit("Music") },
  { name: "picture-none", act: edit("No picture"), theme: "light" },
  { name: "picture-broken", act: edit("Broken picture") },
  { name: "everything", act: edit("Everything") },
  { name: "small", act: edit("Designing"), width: 760, height: 520 },
  { name: "small-everything", act: edit("Everything"), width: 760, height: 520, theme: "light" },
  { name: "large", act: edit("Designing"), width: 1600, height: 1000 },
  { name: "huge", act: edit("Studying"), width: 2560, height: 1400, theme: "light" },
  { name: "text-150", act: edit("Designing"), zoom: 150 },
  { name: "text-200", act: edit("Designing"), zoom: 200, theme: "light" },
  { name: "text-200-small", act: edit("Designing"), width: 760, height: 520, zoom: 200, theme: "light" },
  { name: "pane-timer", act: pane("Studying", "Timer") },
  { name: "pane-buttons", act: pane("Everything", "Buttons"), theme: "light" },
  { name: "pane-party", act: pane("Gaming", "Party") },
  { name: "pane-more", act: pane("Everything", "More options") },
  { name: "pane-more-small", act: pane("Everything", "More options"), width: 760, height: 520 },
  { name: "switcher", act: async (page) => (await edit("Designing")(page), page.locator(".cut-switcher").click()) },
  { name: "output", act: async (page) => (await edit("Designing")(page), page.locator(".cut-signal").click()) },
  { name: "live", act: live(false) },
  { name: "live-edit", act: live(true), theme: "light" },
  { name: "live-edit-small", act: live(true), width: 760, height: 520 },
  { name: "live-edit-200", act: live(true), zoom: 200, width: 760, height: 520, theme: "light" },
  { name: "live-rtl", act: async (page) => (await live(true)(page), page.evaluate(() => { document.documentElement.dir = "rtl"; document.querySelector("#edit-details").focus(); })) },
  { name: "insert", act: button("Designing", "Insert live value"), theme: "light" },
  { name: "picture", act: button("Designing", "Change picture") },
  { name: "me", act: async (page) => (await edit("Everything")(page), page.getByRole("radio", { name: "Me", exact: true }).click()) },
  { name: "list", act: async (page) => (await edit("Music")(page), page.getByRole("radio", { name: "Member list" }).click()), theme: "light" },
  { name: "unsaved-live", act: async (page) => (await edit("Coding")(page), page.locator("#edit-details").fill("Something else entirely")) },
  { name: "unsaved", act: async (page) => (await edit("Gaming")(page), page.locator("#edit-details").fill("Something else entirely")), theme: "light" },
  { name: "wrong", act: async (page) => (await edit("Gaming")(page), page.locator("#edit-name").fill("")) },
  { name: "paused", act: called("pause", { minutes: null }, ["resume"]) },
  { name: "private", act: called("setPrivate", { on: true, minutes: null }, ["setPrivate", { on: false, minutes: null }]), theme: "light" },
  ...both("start", null, { onboarded: false }),
  { name: "start-small", onboarded: false, width: 760, height: 520 },
  { name: "start-second", onboarded: false, engine: "source", act: click("Next") },
  ...["profiles", "templates", "automations", "apps", "settings"].flatMap((p) => both(p, go(p))),
  ...["discord", "privacy", "integrations", "updates", "data", "about"].map((p, i) => ({ name: `settings-${p}`, act: go(p), theme: i % 2 ? "light" : "dark" })),
  ...["profiles", "templates", "automations", "apps", "settings", "discord"].flatMap((p) => [
    { name: `${p}-small`, act: go(p), width: 760, height: 520 },
    { name: `${p}-200`, act: go(p), zoom: 200, theme: "light" },
  ]),
  { name: "discord-own", act: async (p) => { await go("discord")(p); await p.locator("#own-app").click(); }, theme: "light" },
  { name: "discord-custom", act: async (p) => { await go("discord")(p); await p.locator("#own-app").click(); await p.getByLabel("Application ID").fill("123456789012345670"); await p.waitForTimeout(600); return () => p.evaluate(async () => { const { settings } = await window.studio.call("load"); await window.studio.call("setSettings", { settings: { ...settings, appId: "" } }); }); } },
  { name: "discord-refused", act: async (p) => { await go("discord")(p); await p.evaluate(() => window.studio.set({ state: { ...window.studio.get().state, connection: { type: "appIdRefused" } } })); } },
  { name: "profiles-empty", act: go("profiles", (page) => page.getByRole("searchbox").fill("nothing like that")) },
  { name: "profiles-menu", act: go("profiles", click("More actions · Designing")), theme: "light" },
  { name: "details", act: go("profiles", async (page) => (await click("More actions · Designing")(page), page.getByRole("menuitem", { name: "Profile details" }).click())) },
  { name: "switch-new", act: go("automations", click("Add an automatic switch")) },
  { name: "switch-edit", act: go("automations", (page) => page.locator("[data-row] [data-main]").nth(1).click()), theme: "light" },
  { name: "switch-empty", act: emptied("setRules", "rules", go("automations")) },
  { name: "apps-empty", act: emptied("setApps", "apps", go("apps")), theme: "light" },
  { name: "app-link", act: go("apps", click("Link an app")) },
  { name: "picture-address", act: tab("Web address"), theme: "light" },
  { name: "picture-computer", act: tab("Computer") },
  ...uploads,
  { name: "template-small", act: go("templates", (page) => page.locator("[data-row] [data-main]").nth(3).click()), width: 760, height: 520 },
  { name: "text-80", act: edit("Designing"), zoom: 80 },
  { name: "text-200-small", act: edit("Designing"), zoom: 200, width: 760, height: 520 },
  { name: "picture-small-200", act: button("Designing", "Replace · Picture"), zoom: 200, width: 760, height: 520, theme: "light" },
  { name: "me-onyx", act: async (page) => (await edit("Coding")(page), page.getByRole("radio", { name: "Me", exact: true }).click()) },
  { name: "rtl", act: async (page) => (await edit("Everything")(page), page.evaluate(() => (document.documentElement.dir = "rtl")), page.evaluate(() => window.studio.go("templates")), page.waitForTimeout(300)) },
  { name: "rtl-studio", act: async (page) => (await page.evaluate(() => (document.documentElement.dir = "rtl")), edit("Everything")(page)) },
  { name: "refused", act: async (page) => {
    await edit("Coding")(page);
    await page.evaluate(() => { const { state } = window.studio.get(); window.studio.set({ state: { ...state, refused: "The name is too short", confirmed: false } }); });
  } },
  { name: "start-offline", onboarded: false, engine: "source", act: async (page) => {
    await click("Next")(page);
    await page.getByLabel("Application ID").fill("123456789012345678");
    await page.waitForTimeout(1500);
  }, theme: "light" },
  { name: "start-wrong", onboarded: false, engine: "source", act: async (page) => {
    await click("Next")(page);
    await page.getByLabel("Application ID").fill("12345");
    await page.getByLabel("Application ID").blur();
  } },
  { name: "offline", engine: "offline", act: edit("Coding") },
  { name: "profiles-many", act: go("profiles", async (page) => {
    await page.evaluate(() => {
      const { library } = window.studio.get();
      window.studio.set({ library: { ...library, profiles: Array.from({ length: 2000 }, (_, i) => ({ ...library.profiles[i % 9], id: `many${i}`, name: i % 7 ? `Profile ${i + 1}` : `A profile with quite a long name, number ${i + 1}` })) } });
    });
    await page.locator("main ul").first().hover();
    await page.mouse.wheel(0, 9000);
  }) },
  { name: "profiles-one", act: go("profiles", async (page) => {
    await page.evaluate(() => { const { library } = window.studio.get(); window.studio.set({ library: { ...library, profiles: library.profiles.slice(1, 2) } }); });
  }), theme: "light" },
  { name: "update", act: async (page) => {
    await page.evaluate(() => window.studio.call("updateFound", { update: { version: "9.1.0", notes: "## What's Changed\n* **Faster** start\n* Pictures can be framed before you save them\n* The preview shows what friends and you see\n\n**Full Changelog**: https://github.com/RChefo/Presence-Studio/compare/v0.1.0...v9.1.0", date: "2026-12-25" } }));
    await edit("Designing")(page);
  } },
  { name: "update-changelog", act: (page) => page.getByRole("button", { name: "What’s new" }).click(), theme: "light" },
  { name: "delete", act: go("data", click("Delete everything")) },
  { name: "nothing", act: emptied("", "profiles", edit()) },
];
