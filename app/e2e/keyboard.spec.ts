import type { Page } from "@playwright/test";
import { call, expect, open, test } from "./studio";

/** Dialogs, focus and what a screen reader is told. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return "nothing";
    return el.getAttribute("aria-label") ?? document.querySelector(`label[for="${el.id}"]`)?.textContent ?? el.textContent;
  });
const at = (page: Page, name: string | RegExp) => expect.poll(() => focused(page)).toMatch(typeof name === "string" ? new RegExp(`^${name}$`) : name);
/** Focus a control and press Enter, so that the browser knows that the keyboard is in use. */
const enter = async (page: Page, name: string | RegExp, role: "button" | "menuitem" = "button") => {
  await page.getByRole(role, { name, exact: typeof name === "string" }).first().focus();
  await page.keyboard.press("Enter");
};
const go = async (page: Page, to: string, section?: string) => {
  await page.evaluate(([to, section]) => {
    // As after a control that goes with the page. A message at the edge keeps the focus otherwise.
    (document.activeElement as HTMLElement).blur();
    (window.studio.go as (page: string, section?: string) => void)(to!, section);
  }, [to, section]);
  await expect(page.locator("main h1")).toBeFocused();
};

test("the first Escape closes every dialog, and the focus returns", async ({ studio: page }) => {
  const closes = async (back: string | RegExp) => {
    await expect(page.locator("[role=dialog], [role=alertdialog]")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    expect(await focused(page)).not.toBe("Close");
    await page.keyboard.press("Escape");
    await expect(page.locator("[role=dialog], [role=alertdialog]")).toHaveCount(0);
    await at(page, back);
  };
  await enter(page, "Choose: Large image");
  await closes("Choose: Large image");

  await go(page, "automations");
  await enter(page, "Every evening");
  await closes(/Every evening/);

  await go(page, "profiles");
  await enter(page, /^More actions: First/);
  await enter(page, /^Name and icon/, "menuitem");
  await closes(/./);

  await go(page, "settings", "data");
  await enter(page, "Delete everything");
  const question = page.getByRole("alertdialog");
  await expect(question).toHaveAccessibleDescription(/cannot be undone/);
  await at(page, "Cancel");
  await closes("Delete everything");
});

test("a changed dialog is not lost by a click beside it or by Escape", async ({ studio: page }) => {
  await go(page, "automations");
  const rule = page.getByRole("dialog", { name: "New rule" });
  const question = page.getByRole("alertdialog", { name: "Discard your changes?" });
  // Without changes, both simply close it.
  await page.getByRole("button", { name: "Add a rule" }).click();
  await expect(rule).toBeVisible();
  await page.waitForTimeout(250);
  await page.mouse.click(5, 400);
  await expect(rule).toHaveCount(0);

  await page.getByRole("button", { name: "Add a rule" }).click();
  await rule.getByLabel("Name", { exact: true }).fill("Mine");
  await page.waitForTimeout(250);
  await page.mouse.click(5, 400);
  await page.waitForTimeout(300);
  await expect(rule).toBeVisible();
  await expect(question).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();
  await at(page, "Cancel|Keep editing");
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(rule.getByLabel("Name", { exact: true })).toHaveValue("Mine");
  await page.keyboard.press("Escape");
  await question.getByRole("button", { name: "Discard" }).click();
  await expect(rule).toHaveCount(0);

  await go(page, "profiles");
  await page.getByRole("button", { name: /^More actions: First/ }).click();
  await page.getByRole("menuitem", { name: "Name and icon" }).click();
  const details = page.getByRole("dialog", { name: "Name and icon" });
  await details.getByLabel("Name", { exact: true }).fill("Other");
  await page.waitForTimeout(250);
  await page.mouse.click(5, 400);
  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();
});

test("a rule says which of its parts is empty", async ({ studio: page }) => {
  await go(page, "automations");
  await page.getByRole("button", { name: "While an app is in front" }).click();
  const rule = page.getByRole("dialog");
  await rule.getByRole("button", { name: "Save" }).click();
  await expect(rule.getByText("Fill in the marked part.")).toBeVisible();
  await expect(rule.getByRole("button", { name: /Choose an app/ })).toHaveAttribute("data-invalid");
  await at(page, /Choose an app/);
});

test("the focus stays near what was changed in the studio", async ({ studio: page }) => {
  await enter(page, "Add party size");
  await at(page, "People in the party");
  await enter(page, "Remove party");
  await at(page, "Add party size");
  await enter(page, "Add button");
  await at(page, "Button 1 label");
  // Nothing is wrong with a button that was just added.
  await page.waitForTimeout(400);
  await expect(page.locator("#edit-buttons-0-label")).not.toHaveAttribute("aria-invalid");
  await expect(page.getByRole("button", { name: "Go live", exact: true })).toBeEnabled();
  await enter(page, "Add button");
  await at(page, "Button 2 label");
  await enter(page, "Remove: Button 2 label");
  await at(page, "Button 1 label");
  await enter(page, "Remove: Button 1 label");
  await at(page, "Add button");

  await enter(page, "Choose: Large image");
  await page.getByRole("button", { name: "coding", exact: true }).click();
  await at(page, "Replace: Large image");
  await enter(page, "Remove: Large image");
  await at(page, "Choose: Large image");

  // The last step back takes the button with it.
  while (await page.getByRole("button", { name: "Undo", exact: true }).count()) {
    await enter(page, "Undo");
    await page.waitForTimeout(100);
    expect(await focused(page)).not.toBe("nothing");
  }
  await at(page, "More actions");
});

test("the focus goes to a neighbour after a deletion, and to the new page after a change", async ({ studio: page, server }) => {
  const rule = (name: string) => ({ id: "", name, enabled: false, trigger: null, join: "all", conditions: [{ type: "locked" }], action: { type: "pause" }, delayS: 0, cooldownS: 0 });
  const app = (id: string, name: string) => ({ id, name, keys: [], profile: null, ignored: false, privacy: { hideName: false, hideDetails: false } });
  await call(page, "setRules", { rules: [rule("A"), rule("B")] });
  await call(page, "setApps", { apps: [app("spotify", "Spotify"), app("blender", "Blender")] });
  await open(page, server.url);
  const remove = async (name: string, item: string) => {
    await enter(page, new RegExp(`^More actions: ${name}`));
    await enter(page, item, "menuitem");
    await page.waitForTimeout(500);
    expect(await focused(page), name).not.toBe("nothing");
  };
  await go(page, "automations");
  await at(page, "Automations");
  await remove("A", "Delete");
  await at(page, /B/);
  await remove("B", "Delete");
  await enter(page, "Undo");
  await expect(page.getByRole("switch")).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(await focused(page)).not.toBe("nothing");
  await go(page, "apps");
  await remove("Spotify", "Remove");
  await go(page, "profiles");
  await remove("First", "Delete");
  await at(page, /Second/);

  // To the editor.
  await page.locator('[data-row] [data-main]').first().focus();
  await page.keyboard.press("Enter");
  await at(page, "Name");
  await go(page, "profiles");
  await enter(page, "Choose a template");
  await at(page, "Templates");
  await enter(page, "Use template");
  await at(page, "Name");
  await go(page, "profiles");
  await page.getByRole("textbox", { name: "Search" }).or(page.getByRole("searchbox")).fill("nothing like that");
  await enter(page, "Clear search");
  await at(page, "Search");
});

test("a field that has to be changed is one key away from the button", async ({ studio: page }) => {
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByLabel("Details link").fill("example.com");
  await expect(page.getByRole("button", { name: "Go live", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Fewer options" }).click();
  await expect(page.getByLabel("Details link")).toBeHidden();
  const reason = page.getByRole("button", { name: "Check first: Details link" });
  await expect(reason).toBeVisible();
  await expect(page.locator("#go-live")).toHaveAccessibleDescription("Check first: Details link");
  await page.getByLabel("State", { exact: true }).focus();
  await page.keyboard.press("Control+Enter");
  await at(page, "Details link");
  await expect(page.getByLabel("Details link")).toBeInViewport();
  await page.getByLabel("Details link").fill("https://example.com");
  await expect(reason).toBeHidden();
  await expect(page.getByRole("button", { name: "Go live", exact: true })).toBeEnabled();
});

test("going live is read out", async ({ studio: page }) => {
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("status").filter({ hasText: "First is live. Others see it now." })).toHaveCount(1, { timeout: 25_000 });
});

test("shortcuts need a modifier, and the field says why", async ({ studio: page }) => {
  await go(page, "profiles");
  await page.getByRole("button", { name: /^More actions: First/ }).click();
  await page.getByRole("menuitem", { name: "Name and icon" }).click();
  const field = page.getByRole("dialog").getByLabel("Shortcut", { exact: true });
  await field.click();
  await page.keyboard.press("k");
  await expect(page.getByText(/^Hold Ctrl, Alt or .* as well\. Otherwise no other program could use this key any more\.$/)).toBeVisible();
  await page.keyboard.press("Control+c");
  await expect(page.getByText("Many programs use these keys themselves.", { exact: false })).toBeVisible();
  await page.keyboard.press("Control+Alt+k");
  await expect(field).toHaveText("Ctrl Alt K");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await call(page, "load")).library.profiles[0].shortcut).toBe("Ctrl+Alt+K");
});

test("buttons and switches have names of their own", async ({ studio: page }) => {
  const twice = () =>
    page.evaluate(() => {
      const names = [...document.querySelectorAll<HTMLElement>("main button, main [role=switch]")].map((e) => e.getAttribute("aria-label") ?? e.textContent!.trim());
      return names.filter((n, i) => names.indexOf(n) !== i);
    });
  for (const to of ["profiles", "templates"]) {
    await go(page, to);
    await page.waitForTimeout(200);
    expect(await twice(), to).toEqual([]);
  }
  // One stop for the whole list, and the arrow keys inside.
  const list = page.locator("main ul");
  expect(await list.locator("button:not([tabindex='-1'])").count()).toBe(2);
  await list.locator("[data-main][tabindex='0']").focus();
  await page.keyboard.press("ArrowDown");
  await at(page, /^Quiet coding/);
  await expect(list.locator("[data-main][aria-pressed=true]")).toContainText("Quiet coding");
  await page.keyboard.press("End");
  await expect(list.locator("li").last().locator("[data-main]")).toBeFocused();
});

test("a damaged file is explained in plain words, and the message does not follow to other pages", async ({ studio: page }) => {
  await go(page, "templates");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import template" }).click();
  await (await chooser).setFiles({ name: "t.json", mimeType: "application/json", buffer: Buffer.from("not json at all") });
  await expect(page.getByText("This template was not accepted").first()).toBeVisible();
  await expect(page.getByText(/Unexpected token|JSON/)).toBeHidden();
  await go(page, "profiles");
  await expect(page.getByText("This template was not accepted")).toHaveCount(0);
});

test("the first run goes on where it was", async ({ empty: page, server }) => {
  await page.getByRole("button", { name: "Start", exact: true }).click();
  // What the step is for has the weight, and going on without it does not.
  const weight = (name: string) => page.getByRole("button", { name }).evaluate((e) => getComputedStyle(e).backgroundColor);
  const strong = await weight("Open the Developer Portal");
  expect(await weight("I will do this later")).not.toBe(strong);
  await page.getByLabel("Application ID").fill("123456789012345678");
  await expect(page.getByText("Connected as", { exact: false })).toBeVisible({ timeout: 25_000 });
  await expect.poll(() => weight("Next")).toBe(strong);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Reading" }).click();
  await open(page, server.url);
  await expect(page.getByRole("button", { name: "Reading" })).toHaveAttribute("aria-pressed", "true");
});
