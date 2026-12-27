import { readFileSync } from "node:fs";
import { call, card, expect, goLive, note, open, openProfiles, output, pane, profile, test } from "./studio";

/** The engine sends at most five updates in twenty seconds, so an earlier test can make this one wait. */
const shown = (what: () => unknown) => expect.poll(what, { timeout: 25_000 });
const nav = async (page: import("@playwright/test").Page, name: string, menu = "Pages") => {
  await page.getByRole("banner").getByRole("button", { name: menu }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};

test("first run creates the chosen profiles and starts nothing with the computer", async ({ empty: page }) => {
  // An example is chosen from the start. The preview shows it and follows the choice.
  await expect(page.getByRole("button", { name: "Gaming" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Gaming" }).click();
  await expect(page.getByRole("button", { name: "Open the studio" })).toBeDisabled();
  await page.getByRole("button", { name: "Coding" }).click();
  await page.getByRole("button", { name: "Reading" }).click();
  await expect(page.locator(".work-sample").getByText("Reading A good book")).toBeVisible();
  await page.getByText("How it runs").click();
  await expect(page.getByRole("switch", { name: "Start with the computer" })).not.toBeChecked();
  await page.getByRole("button", { name: "Open the studio" }).click();
  await expect(page.locator(".cut-switcher")).toHaveText("Reading");
  await expect(card(page)).toBeVisible();
  const all = await call(page, "load");
  expect(all.library.profiles.map((p: { name: string }) => p.name)).toEqual(["Reading", "Coding"]);
  expect(all.settings).toMatchObject({ onboarded: true, appId: "", detection: { enabled: false }, allowed: [] });
  expect(all.state.startsAtLogin).toBe(false);
});

test("nobody needs a Discord application: install, choose, Apply", async ({ empty: page, discord }) => {
  discord.lines.length = 0;
  await expect(page.getByText(/application|ID\b|Developer/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Open the studio" }).click();
  await expect.poll(() => page.evaluate(() => window.studio.get().state.connection.type), { timeout: 40_000 }).toBe("connected");
  // Without a name of its own, a profile has the name of Presence Studio, whatever the application is called.
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("");
  await expect(name).toHaveAttribute("placeholder", "Presence Studio");
  await expect(card(page)).toContainText("Presence Studio");
  await goLive(page).click();
  await shown(() => discord.activity).toMatchObject({ name: "Presence Studio" });
  await name.fill("My own name");
  await goLive(page).click();
  await shown(() => discord.activity).toMatchObject({ name: "My own name" });
  // The tab with pictures of an application is only for somebody who has one.
  await page.locator(".cut-pair [data-slot=large]").click();
  await expect(page.getByRole("radio", { name: "Computer" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Discord pictures" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.studio.go("settings"));
  await page.getByRole("button", { name: "Discord", exact: true }).or(page.getByRole("tab", { name: "Discord", exact: true })).or(page.getByRole("link", { name: "Discord", exact: true })).first().click();
  await expect(page.getByLabel("Application ID")).toBeHidden();
  await page.getByText("Advanced: use your own Discord app").click();
  await page.getByLabel("Application ID").fill("123456789012345670");
  await page.getByRole("button", { name: "Use the Presence Studio app" }).click();
  await expect.poll(async () => (await call(page, "load")).settings.appId).toBe("");
});

test("a draft goes live exactly as written, and only when asked", async ({ studio: page, discord }) => {
  await page.getByLabel("First line", { exact: true }).fill("Reading the map");
  await page.getByLabel("Second line", { exact: true }).fill("Room {profile}");
  await pane(page, "buttons");
  await page.getByRole("button", { name: "Add button" }).click();
  await page.getByLabel("Button 1 label", { exact: true }).fill("Site");
  await page.getByLabel("Button 1 link", { exact: true }).fill("https://example.com/a");
  const draft = card(page);
  await expect(draft.getByText("Reading the map")).toBeVisible();
  await expect(draft.getByText("Room First")).toBeVisible();
  expect(discord.activity).toBeUndefined();
  await goLive(page).click();
  await shown(() => discord.activity).toMatchObject({ type: 0, name: "First", details: "Reading the map", state: "Room First", buttons: [{ label: "Site", url: "https://example.com/a" }] });
  await expect(note(page)).toHaveText("On Discord");
  await expect(output(page)).toHaveText("First is on Discord.", { useInnerText: true });
  await expect(page.getByRole("button", { name: "This is live" })).toBeVisible();
});

test("undo, redo, and a draft that survives closing the window", async ({ studio: page, server }) => {
  const details = page.getByLabel("First line", { exact: true });
  await details.fill("Changed");
  await expect(note(page)).toHaveAttribute("title", "Unsaved: first line");
  const kind = page.getByRole("combobox", { name: "Activity" });
  await kind.click();
  await page.getByRole("option", { name: "Watching" }).click();
  await expect(kind).toHaveText("Watching");
  await page.keyboard.press("Control+z");
  await expect(kind).toHaveText("Playing");
  await page.keyboard.press("Control+z");
  await expect(details).toHaveValue("One");
  await page.keyboard.press("Control+y");
  await expect(details).toHaveValue("Changed");
  await page.waitForTimeout(500);
  await open(page, server.url);
  await expect(details).toHaveValue("Changed");
  await page.keyboard.press("Control+s");
  await expect(note(page)).not.toHaveAttribute("data-dirty");
  expect((await call(page, "load")).library.profiles[0].activity.details).toBe("Changed");
});

test("explains values that Discord would refuse", async ({ studio: page }) => {
  await page.getByLabel("First line", { exact: true }).fill("x".repeat(130));
  await expect(page.getByText("Too long for Discord. The end will be cut.")).toBeVisible();
  await expect(page.getByText("130/128")).toBeVisible();
  await pane(page, "buttons");
  await page.getByRole("button", { name: "Add button" }).click();
  await page.getByLabel("Button 1 label", { exact: true }).fill("Site");
  await page.getByLabel("Button 1 link", { exact: true }).fill("ftp://example.com");
  await expect(page.getByText("Use a web address that starts with https://")).toBeVisible();
  await expect(goLive(page)).toBeDisabled();
});

test("completes live values with the keyboard", async ({ studio: page }) => {
  const state = page.getByLabel("Second line", { exact: true });
  await state.fill("In {pro");
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(state).toHaveValue("In {profile}");
  await expect(card(page).getByText("In First")).toBeVisible();
});

test("pause, resume, private mode and clear reach Discord", async ({ studio: page, discord }) => {
  await goLive(page).click();
  await shown(() => discord.activity?.details).toBe("One");
  await page.getByRole("button", { name: "Pause" }).click();
  await shown(() => discord.activity).toBeNull();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await shown(() => discord.activity?.details).toBe("One");
  await page.getByRole("button", { name: "Go private" }).click();
  await shown(() => discord.activity).toBeNull();
  await expect(output(page)).toHaveText("Private mode is on");
  await expect(note(page)).toHaveText("Nobody sees this");
});

test("comes back when Discord restarts", async ({ studio: page, discord }) => {
  await goLive(page).click();
  await shown(() => discord.activity?.details).toBe("One");
  await discord.stop();
  try {
    await expect(output(page)).toHaveText("Discord is not running");
  } finally {
    discord.lines.length = 0;
    discord.start();
  }
  await shown(() => discord.activity?.details).toBe("One");
  await expect(output(page)).toHaveText("First is on Discord.", { useInnerText: true });
});

test("switches with the keyboard", async ({ studio: page, discord }) => {
  await page.keyboard.press("Control+2");
  await expect(page.getByLabel("First line", { exact: true })).toHaveValue("Two");
  await page.keyboard.press("Control+Enter");
  await shown(() => discord.activity?.details).toBe("Two");
});

test("builds, tests and removes a rule", async ({ studio: page, discord }) => {
  await nav(page, "Schedules & more", "Automatic");
  await page.getByRole("button", { name: "Every evening" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Choose a profile", { exact: false }).last()).toBeVisible();
  // All day, so that the test does not depend on the clock.
  await dialog.getByLabel("From").fill("00:00");
  await dialog.getByLabel("To", { exact: true }).fill("00:00");
  await dialog.getByRole("combobox", { name: "Profile" }).click();
  await page.getByRole("option", { name: "Second" }).click();
  await expect(dialog.getByText("This would switch right now.")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Showing now")).toBeVisible({ timeout: 25_000 });
  await shown(() => discord.activity?.details).toBe("Two");
  await page.getByRole("button", { name: /^More actions · / }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByText("Nothing switches by itself yet")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Showing now")).toBeVisible({ timeout: 25_000 });
});

test("every template is accepted by the engine without a problem", async ({ studio: page }) => {
  await nav(page, "Templates");
  await expect.poll(() => page.getByRole("listitem").count()).toBeGreaterThan(25);
  const { readdirSync } = await import("node:fs");
  for (const file of readdirSync("../templates")) {
    const x = JSON.parse(readFileSync(`../templates/${file}`, "utf8"));
    const image = (i?: { src: string }) => ({ text: "", url: "", ...i, src: i?.src.replace(/^art:(.*)/, "https://example.com/$1.png") ?? "" });
    const p = profile(x.name, {}, { subject: x.subject ?? "" });
    p.activity = { ...p.activity, name: "", ...x.activity, large: image(x.activity.large), small: image(x.activity.small) };
    const { issues } = await call(page, "render", { activity: p.activity, profile: "", subject: p.subject });
    expect(issues, file).toEqual([]);
  }
  await page.getByRole("button", { name: /^Focus timer/ }).click();
  await page.getByRole("button", { name: "Use template", exact: true }).click();
  await expect(page.getByLabel("First line", { exact: true })).toHaveValue("In a focus session");
});

test("refuses a harmful template and takes a good one", async ({ studio: page }) => {
  await nav(page, "Templates");
  const load = async (contents: object) => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Import template" }).click();
    await (await chooser).setFiles({ name: "t.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(contents)) });
  };
  const good = { format: 1, id: "mine", name: "Mine", category: "gaming", activity: { details: "Hello" } };
  await load({ ...good, activity: { buttons: [{ label: "x", url: "javascript:alert(1)" }] } });
  await expect(page.getByText("This template was not accepted").first()).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await load(good);
  await page.getByRole("dialog").getByRole("button", { name: "Use template" }).click();
  await expect(page.getByLabel("First line", { exact: true })).toHaveValue("Hello");
});

test("deleting a profile can be undone", async ({ studio: page }) => {
  await nav(page, "Profiles");
  await page.getByRole("button", { name: /^More actions · First/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByText("1 profile", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("2 profiles")).toBeVisible();
});

test("private values stay empty until they are allowed", async ({ studio: page }) => {
  await page.getByLabel("Second line", { exact: true }).fill("In {project}");
  await expect(page.getByText("Project is private and switched off.")).toBeVisible();
  await page.getByRole("region", { name: "Edit the draft" }).getByRole("button", { name: "Settings" }).click();
  await page.getByRole("switch", { name: /^Project/ }).click();
  await nav(page, "Studio");
  await expect(page.getByText("Project is private and switched off.")).toBeHidden();
  expect((await call(page, "load")).settings.allowed).toEqual(["project"]);
});

test("the window follows a change made elsewhere", async ({ studio: page, context, server }) => {
  const other = await context.newPage();
  await open(other, server.url);
  const [first] = (await call(other, "load")).library.profiles;
  await call(other, "saveProfile", { profile: { ...first, name: "Renamed" } });
  await expect(page.locator(".cut-switcher")).toHaveText("Renamed");
  await openProfiles(page);
  await expect(page.locator("[data-row] [data-main]").first()).toContainText("Renamed");
});
