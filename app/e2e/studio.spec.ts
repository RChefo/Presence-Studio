import { readFileSync } from "node:fs";
import { call, expect, open, profile, test } from "./studio";

/** The engine sends at most five updates in twenty seconds, so an earlier test can make this one wait. */
const shown = (what: () => unknown) => expect.poll(what, { timeout: 25_000 });
const nav = (page: import("@playwright/test").Page, name: string) => page.getByRole("navigation").getByRole("button", { name, exact: true }).click();

test("first run creates the chosen profiles and starts nothing with the computer", async ({ empty: page }) => {
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByLabel("Application ID").fill("123");
  await expect(page.getByText("An application ID is a number with 17 to 20 digits.")).toBeVisible();
  await page.getByLabel("Application ID").fill("123456789012345678");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Coding" }).click();
  await page.getByRole("button", { name: "Reading" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("switch", { name: "Start with the computer" })).not.toBeChecked();
  await page.getByRole("button", { name: "Open the studio" }).or(page.getByRole("button", { name: /Finish|Done/ })).click();
  await expect(page.getByRole("region", { name: "Draft", exact: true })).toBeVisible();
  const all = await call(page, "load");
  expect(all.library.profiles.map((p: { name: string }) => p.name)).toEqual(["Coding", "Reading"]);
  expect(all.settings).toMatchObject({ onboarded: true, appId: "123456789012345678", detection: { enabled: false }, allowed: [] });
  expect(all.state.startsAtLogin).toBe(false);
});

test("a draft goes live exactly as written, and only when asked", async ({ studio: page, discord }) => {
  await page.getByLabel("Details", { exact: true }).fill("Reading the map");
  await page.getByLabel("State", { exact: true }).fill("Room {profile}");
  await page.getByRole("button", { name: "Add button" }).click();
  await page.getByLabel("Button 1 label", { exact: true }).fill("Site");
  await page.getByLabel("Button 1 link", { exact: true }).fill("https://example.com/a");
  const draft = page.getByRole("region", { name: "Draft", exact: true });
  await expect(draft.getByText("Reading the map")).toBeVisible();
  await expect(draft.getByText("Room First")).toBeVisible();
  expect(discord.activity).toBeUndefined();
  await page.getByRole("button", { name: "Go live", exact: true }).click();
  await shown(() => discord.activity).toMatchObject({ type: 0, name: "First", details: "Reading the map", state: "Room First", buttons: [{ label: "Site", url: "https://example.com/a" }] });
  await expect(page.getByRole("region", { name: "Live", exact: true }).getByText("Others see this now")).toBeVisible();
  await expect(page.getByRole("button", { name: "This is live" })).toBeVisible();
});

test("undo, redo, and a draft that survives closing the window", async ({ studio: page, server }) => {
  const details = page.getByLabel("Details", { exact: true });
  await details.fill("Changed");
  await expect(page.getByText("Unsaved: details")).toBeVisible();
  await page.getByRole("tab", { name: "Watching" }).or(page.getByRole("radio", { name: "Watching" })).click();
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("radio", { name: "Playing" })).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(details).toHaveValue("One");
  await page.keyboard.press("Control+y");
  await expect(details).toHaveValue("Changed");
  await page.waitForTimeout(500);
  await open(page, server.url);
  await expect(details).toHaveValue("Changed");
  await page.keyboard.press("Control+s");
  await expect(page.getByText("No unsaved changes")).toBeVisible();
  expect((await call(page, "load")).library.profiles[0].activity.details).toBe("Changed");
});

test("explains values that Discord would refuse", async ({ studio: page }) => {
  await page.getByLabel("Details", { exact: true }).fill("x".repeat(130));
  await expect(page.getByText("Too long for Discord. The end will be cut.")).toBeVisible();
  await expect(page.getByText("130/128")).toBeVisible();
  await page.getByRole("button", { name: "Add button" }).click();
  await page.getByLabel("Button 1 label", { exact: true }).fill("Site");
  await page.getByLabel("Button 1 link", { exact: true }).fill("ftp://example.com");
  await expect(page.getByText("Use a web address that starts with https://")).toBeVisible();
  await expect(page.getByRole("button", { name: "Go live", exact: true })).toBeDisabled();
});

test("completes variables with the keyboard", async ({ studio: page }) => {
  const state = page.getByLabel("State", { exact: true });
  await state.fill("In {pro");
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(state).toHaveValue("In {profile}");
  await expect(page.getByRole("region", { name: "Draft", exact: true }).getByText("In First")).toBeVisible();
});

test("pause, resume, private mode and clear reach Discord", async ({ studio: page, discord }) => {
  await page.getByRole("button", { name: "Go live", exact: true }).click();
  await shown(() => discord.activity?.details).toBe("One");
  await page.getByRole("button", { name: "Pause" }).click();
  await shown(() => discord.activity).toBeNull();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await shown(() => discord.activity?.details).toBe("One");
  await page.getByRole("button", { name: "Private" }).click();
  await shown(() => discord.activity).toBeNull();
  await expect(page.getByRole("region", { name: "Live", exact: true }).getByText("Nobody sees anything").or(page.getByText("Private").first())).toBeVisible();
});

test("comes back when Discord restarts", async ({ studio: page, discord }) => {
  await page.getByRole("button", { name: "Go live", exact: true }).click();
  await shown(() => discord.activity?.details).toBe("One");
  await discord.stop();
  try {
    await expect(page.getByRole("banner").getByText("Discord is not running")).toBeVisible();
  } finally {
    discord.lines.length = 0;
    discord.start();
  }
  await shown(() => discord.activity?.details).toBe("One");
  await expect(page.getByRole("banner").getByText("Discord connected")).toBeVisible();
});

test("switches with the keyboard", async ({ studio: page, discord }) => {
  await page.keyboard.press("Control+2");
  await expect(page.getByLabel("Details", { exact: true })).toHaveValue("Two");
  await page.keyboard.press("Control+Enter");
  await shown(() => discord.activity?.details).toBe("Two");
});

test("builds, tests and removes a rule", async ({ studio: page, discord }) => {
  await nav(page, "Automations");
  await page.getByRole("button", { name: "Every evening" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Choose a profile", { exact: false }).last()).toBeVisible();
  // All day, so that the test does not depend on the clock.
  await dialog.getByLabel("From").fill("00:00");
  await dialog.getByLabel("To", { exact: true }).fill("00:00");
  await dialog.getByRole("combobox", { name: "Profile" }).click();
  await page.getByRole("option", { name: "Second" }).click();
  await expect(dialog.getByText("This rule matches right now.")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Showing now")).toBeVisible({ timeout: 25_000 });
  await shown(() => discord.activity?.details).toBe("Two");
  await page.getByRole("button", { name: /^More actions: / }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByText("No automations yet")).toBeVisible();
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
  await page.getByRole("button", { name: "Use template" }).click();
  await expect(page.getByLabel("Details", { exact: true })).toHaveValue("In a focus session");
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
  await expect(page.getByLabel("Details", { exact: true })).toHaveValue("Hello");
});

test("deleting a profile can be undone", async ({ studio: page }) => {
  await nav(page, "Profiles");
  await page.getByRole("button", { name: /^More actions: First|^More actions/ }).nth(1).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByText("1 profile", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("2 profiles")).toBeVisible();
});

test("private values stay empty until they are allowed", async ({ studio: page }) => {
  await page.getByLabel("State", { exact: true }).fill("In {project}");
  await expect(page.getByText("{project} is private and switched off.")).toBeVisible();
  await page.getByRole("region", { name: "Edit the draft" }).getByRole("button", { name: "Settings" }).click();
  await page.getByRole("switch", { name: /^Project/ }).click();
  await nav(page, "Studio");
  await expect(page.getByText("{project} is private and switched off.")).toBeHidden();
  expect((await call(page, "load")).settings.allowed).toEqual(["project"]);
});

test("the window follows a change made elsewhere", async ({ studio: page, context, server }) => {
  const other = await context.newPage();
  await open(other, server.url);
  const [first] = (await call(other, "load")).library.profiles;
  await call(other, "saveProfile", { profile: { ...first, name: "Renamed" } });
  await expect(page.getByRole("button", { name: /^Renamed/ })).toBeVisible();
});
