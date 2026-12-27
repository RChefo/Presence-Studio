import type { Page } from "@playwright/test";
import { call, expect, goLive, note as who, open, openProfiles, output, test } from "./studio";

/** Whether others see it, and what a deletion takes along: the window must say and keep what is true. */
const soon = { timeout: 25_000 };
/** The engine sends at most five updates in twenty seconds. */
const shown = (what: () => unknown) => expect.poll(what, soon);
/** The words beside a profile in the list of the studio. */
const tag = (page: Page, name: string) => page.getByRole("dialog", { name: "Profiles" }).locator("[data-main]", { hasText: name }).locator("span").last();
/** What the title bar explains when it is opened. */
const explained = async (page: Page, text: string) => {
  await page.locator(".cut-signal").click();
  await expect(page.getByRole("dialog").getByText(text)).toBeVisible();
  await page.keyboard.press("Escape");
};
/** Show a state that the stand-in Discord cannot produce. */
const pretend = (page: Page, state: object) => page.evaluate((s) => window.studio.set({ state: { ...window.studio.get().state, ...s } }), state);

test("says live only while Discord is connected and has confirmed it", async ({ studio: page, discord }) => {
  await goLive(page).click();
  await expect(goLive(page)).toHaveText("This is live", soon);
  await expect(who(page)).toHaveText("On Discord");
  await expect(output(page)).toHaveText("First is on Discord.", { useInnerText: true });
  await openProfiles(page);
  await expect(tag(page, "First")).toHaveText("Live");
  const orange = await tag(page, "First").evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.keyboard.press("Escape");

  const never = async (button: string, word: string, bar: string) => {
    await expect(goLive(page)).toHaveText(button);
    await expect(output(page)).toHaveText(bar, { useInnerText: true });
    await expect(page.getByText("On Discord", { exact: true })).toBeHidden();
    await openProfiles(page);
    await expect(tag(page, "First")).toHaveText(word);
    await expect.poll(() => tag(page, "First").evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(orange);
    await page.keyboard.press("Escape");
  };
  await discord.stop();
  try {
    await never("Waiting for Discord", "Waiting", "Discord is not running");
    await page.evaluate(() => window.studio.go("profiles"));
    await expect(page.locator("[data-row]").first()).toContainText("Waiting");
    await page.evaluate(() => window.studio.go("studio"));
  } finally {
    discord.start();
  }
  await expect(goLive(page)).toHaveText("This is live", soon);

  await pretend(page, { confirmed: false });
  await never("Sending to Discord", "Sending", "Sending to Discord");
  await pretend(page, { connection: { type: "appIdRefused" } });
  await never("Not connected to Discord", "Not connected", "Discord doesn’t know this app");
  await pretend(page, { connection: { type: "connected", user: { id: "1", username: "tester", global_name: null, avatar: null } }, refused: 'child "activity" fails because [child "details" fails]' });
  await never("Discord refused this", "Refused", "Discord refused this");
  await explained(page, "Discord did not accept this.");
  await expect(who(page)).toContainText("Discord did not accept this.");
  await expect(page.getByText('child "activity"')).toBeHidden();
});

test("private mode says so, and the button leaves it and goes live", async ({ studio: page, discord }) => {
  await page.getByRole("button", { name: "Go private", exact: true }).click();
  await expect(output(page)).toHaveText("Private mode is on");
  await explained(page, "Leave private mode to be seen again.");
  await expect(goLive(page)).toHaveText("Leave private mode and apply");
  await goLive(page).click();
  await shown(() => discord.activity?.details).toBe("One");
  await expect(goLive(page)).toHaveText("This is live", soon);
  expect((await call(page, "load")).state.private).toBe(false);
});

test("a pause says so, and the button ends it", async ({ studio: page, discord }) => {
  await goLive(page).click();
  await shown(() => discord.activity?.details).toBe("One");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(output(page)).toHaveText("Paused");
  await expect(who(page)).toHaveText("Others see nothing until you resume.");
  // One of the two: a label that changes, or a pressed state.
  await expect(page.getByRole("button", { name: "Resume", exact: true })).not.toHaveAttribute("aria-pressed");
  await expect(goLive(page)).toHaveText("Resume and apply");
  await goLive(page).click();
  await expect(goLive(page)).toHaveText("This is live", soon);
});

test("undo brings a deleted profile back with everything that belonged to it", async ({ studio: page, server }) => {
  const { library, settings } = await call(page, "load");
  const [first, second] = library.profiles.map((p: { id: string }) => p.id);
  const night = { type: "timeBetween", from: 0, to: 1, days: 127 };
  const rule = (name: string, action: object) => ({ id: "", name, enabled: false, trigger: null, join: "all", conditions: [night], action, delayS: 0, cooldownS: 0 });
  await call(page, "setRules", { rules: [
    rule("Shows it", { type: "activate", profile: first }),
    rule("Takes turns", { type: "rotate", profiles: [first, second], minutes: 5, order: "sequential" }),
  ] });
  await call(page, "setApps", { apps: [{ id: "spotify", name: "Spotify", keys: [], profile: first, ignored: false, privacy: { hideName: false, hideDetails: false } }] });
  await call(page, "setSettings", { settings: { ...settings, fallbackProfile: first } });
  await open(page, server.url);
  await page.getByLabel("First line", { exact: true }).fill("Not saved yet");
  await expect(who(page)).toHaveAttribute("title", "Unsaved: first line");
  const kept = async () => {
    const { library: l, settings: s } = await call(page, "load");
    const inWindow = await page.evaluate(() => { const { library, settings } = window.studio.get(); return { library, settings }; });
    const pick = (l: any, s: any) => ({ profiles: l.profiles.map((p: any) => p.id), rules: l.rules.map((r: any) => r.action), apps: l.apps.map((a: any) => a.profile), draft: l.drafts[first]?.details, fallback: s.fallbackProfile });
    return { engine: pick(l, s), window: pick(inWindow.library, inWindow.settings) };
  };
  const before = {
    profiles: [first, second], apps: [first], draft: "Not saved yet", fallback: first,
    rules: [{ type: "activate", profile: first }, { type: "rotate", profiles: [first, second], minutes: 5, order: "sequential" }],
  };
  await expect.poll(kept).toEqual({ engine: before, window: before });

  await page.evaluate(() => window.studio.go("profiles"));
  // Twice, because the second time used to start from what the first had broken.
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: /^More actions · First/ }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByText("1 profile", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("2 profiles")).toBeVisible();
    await expect.poll(kept).toEqual({ engine: before, window: before });
  }
  // The next change of a rule sends all rules.
  await page.evaluate(() => window.studio.go("automations"));
  await page.getByRole("switch", { name: "Takes turns" }).click();
  await expect.poll(async () => (await call(page, "load")).library.rules.map((r: any) => r.enabled)).toEqual([false, true]);
  await expect.poll(kept).toEqual({ engine: before, window: before });
  await page.evaluate(() => window.studio.go("studio"));
  await expect(page.getByLabel("First line", { exact: true })).toHaveValue("Not saved yet");
});

test("undo keeps the place of a rule and an app", async ({ studio: page, server }) => {
  const rule = (name: string) => ({ id: "", name, enabled: false, trigger: null, join: "all", conditions: [{ type: "locked" }], action: { type: "pause" }, delayS: 0, cooldownS: 0 });
  await call(page, "setRules", { rules: ["A", "B", "C"].map(rule) });
  await open(page, server.url);
  await page.evaluate(() => window.studio.go("automations"));
  await page.getByRole("button", { name: /^More actions · B/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("switch")).toHaveCount(2);
  // A change made in between stays.
  await page.getByRole("switch", { name: "C" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await call(page, "load")).library.rules.map((r: any) => `${r.name}${r.enabled ? "+" : ""}`)).toEqual(["A", "B", "C+"]);
});

test("an address that is too long keeps the profile from going live", async ({ studio: page, server }) => {
  await page.getByRole("button", { name: "Choose · Picture" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Web address" }).or(dialog.getByRole("tab", { name: "Web address" })).click();
  await dialog.getByRole("textbox").fill(`https://example.com/${"x".repeat(330)}`);
  await dialog.getByRole("button", { name: "Use this picture" }).click();
  await expect(dialog.getByText("Too long. Discord takes up to 300 characters here.")).toBeVisible();
  await expect(dialog).toBeVisible();
  // One that was saved earlier or came with a file.
  await page.keyboard.press("Escape");
  const [first] = (await call(page, "load")).library.profiles;
  await call(page, "saveProfile", { profile: { ...first, activity: { ...first.activity, large: { src: `https://example.com/${"x".repeat(330)}`, text: "", url: "" } } } });
  await open(page, server.url);
  await expect(page.getByText("Too long for Discord. The end will be cut.")).toBeHidden();
  await expect(goLive(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Check first: Picture" })).toBeVisible();
});

const bring = async (page: Page, name: string, choice: string, enabled = true) => {
  const [first] = (await call(page, "load")).library.profiles;
  const rule = { id: "r1", name: "Locked", enabled, trigger: null, join: "all", conditions: [{ type: "locked" }], action: { type: "pause" }, delayS: 0, cooldownS: 0 };
  const file = { format: "presence-studio", version: 1, library: { version: 1, profiles: [{ ...first, name }], rules: [rule], apps: [], drafts: {}, favoriteTemplates: [] } };
  await page.evaluate(() => window.studio.go("settings", "data"));
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await (await chooser).setFiles({ name: "all.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await page.getByRole("dialog").getByRole("button", { name: choice }).click();
  await expect(page.getByText("1 profile imported").first()).toBeVisible();
  return call(page, "load");
};
const note = (page: Page, text: string) => page.getByRole("region", { name: "Notifications" }).getByText(text);

test("replacing everything by a file brings it back as it was, pauses the presence and says so", async ({ studio: page }) => {
  const all = await bring(page, "From the file", "Replace what I have");
  await expect(note(page, "Your presence is paused until you resume it.")).toBeVisible();
  await expect(note(page, "switched off")).toHaveCount(0);
  expect(all.library.profiles.map((p: any) => p.name)).toEqual(["From the file"]);
  expect(all.library.rules.map((r: any) => r.enabled)).toEqual([true]);
  expect(all.state.paused).toBeTruthy();
});

test("adding from a file says that the automations are switched off", async ({ studio: page }) => {
  const all = await bring(page, "From the file", "Add to what I have");
  await expect(note(page, "The added automatic switches are off.")).toBeVisible();
  await expect(note(page, "paused")).toHaveCount(0);
  expect(all.library.profiles.map((p: any) => p.name)).toEqual(["First", "Second", "From the file"]);
  expect(all.library.rules.map((r: any) => r.enabled)).toEqual([false]);
  expect(all.state.paused).toBeFalsy();
});

test("what the disk refuses goes back, and nothing claims that it was done", async ({ studio: page, server }) => {
  const app = (id: string) => ({ id: `custom:${id}.exe`, name: id, keys: [`${id}.exe`], profile: null, ignored: false, privacy: { hideName: false, hideDetails: false } });
  await call(page, "setApps", { apps: ["One", "Two"].map(app) });
  // Answer as the engine does when it cannot write. Everything else reaches the real one.
  await page.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const { event, data } = JSON.parse(String(message));
      const { id, method } = event === "engine:send" ? JSON.parse(data) : { id: 0, method: "" };
      if (method !== "setApps") return server.send(message);
      ws.send(JSON.stringify({ type: "custom", event: "engine:line", data: JSON.stringify({ id, error: { code: "disk", message: "refused by the test" } }) }));
    });
  });
  await open(page, server.url);
  await page.evaluate(() => window.studio.go("apps"));
  const names = () => page.locator("[data-row]").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-row")));
  const both = ["custom:One.exe", "custom:Two.exe"];
  await expect.poll(names).toEqual(both);
  await page.getByRole("button", { name: /^More actions · One/ }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(note(page, "It could not be written to disk.")).toBeVisible();
  await expect.poll(names).toEqual(both);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  // Hiding is refused as well, and the entry must not look hidden.
  await page.getByRole("button", { name: /^More actions · One/ }).click();
  await page.getByRole("menuitemcheckbox").first().click();
  await expect.poll(() => page.evaluate(() => window.studio.get().library.apps.map((a: any) => [a.ignored, a.privacy.hideName, a.privacy.hideDetails]))).toEqual([[false, false, false], [false, false, false]]);
});
