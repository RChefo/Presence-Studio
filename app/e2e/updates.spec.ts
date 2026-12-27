import type { Page } from "@playwright/test";
import { call, expect, test } from "./studio";

type Fake = { sent: string[]; answer: (command: string, result: unknown, fails?: boolean) => void; progress: (step: object) => void };
declare global {
  interface Window {
    fake: Fake;
  }
}

/** Stands in for the program around the page: it keeps what the page asks for until the test answers. */
async function program(page: Page) {
  await page.addInitScript(() => {
    const waiting: Record<string, [(v: unknown) => void, (e: unknown) => void]> = {};
    const callbacks: ((v: unknown) => void)[] = [];
    let channel = -1;
    let count = 0;
    window.fake = {
      sent: [],
      answer: (command, result, fails) => waiting[command]![fails ? 1 : 0](result),
      progress: (step) => callbacks[channel]!({ index: count++, message: step }),
    };
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: (f: (v: unknown) => void) => callbacks.push(f) - 1,
        unregisterCallback: () => {},
        invoke(command: string, args: { progress?: { id: number } }) {
          window.fake.sent.push(command);
          if (command === "updates_supported") return Promise.resolve(true);
          if (command === "cancel_update") return Promise.resolve();
          if (args?.progress) [channel, count] = [args.progress.id, 0];
          return new Promise((yes, no) => (waiting[command] = [yes, no]));
        },
      },
    });
  });
  await page.reload();
  await page.waitForFunction(() => window.studio?.get().status === "ready");
}
const answer = (page: Page, command: string, result: unknown, fails = false) => page.evaluate(([c, r, f]) => window.fake.answer(c, r, f), [command, result, fails] as [string, unknown, boolean]);
const progress = (page: Page, step: object) => page.evaluate((s) => window.fake.progress(s), step);
const sent = (page: Page, command: string) => page.evaluate((c) => window.fake.sent.filter((s) => s === c).length, command);
const update = { version: "9.1.0", notes: "## What's Changed\n* **Faster** start\n* <img src=x onerror=alert(1)>Safe\n\n**Full Changelog**: https://example.com", date: "2026-12-25" };
const found = (page: Page, u: object | null = update) => call(page, "updateFound", { update: u });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("an update is announced on every page with its changelog, and installs with real progress", async ({ studio: page }) => {
  await program(page);
  await found(page);
  await expect(page.getByText("Version 9.1.0 available")).toBeVisible();
  await expect(page.getByText(/^Current version \d/)).toBeVisible();
  await page.evaluate(() => window.studio.go("profiles"));
  await expect(page.getByText("Version 9.1.0 available")).toBeVisible();

  await button(page, "What’s new").click();
  const dialog = page.getByRole("dialog", { name: "Version 9.1.0 available" });
  await expect(dialog.getByRole("heading", { name: "What's Changed" })).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveText(["Faster start", "Safe"]);
  await dialog.getByRole("button", { name: "Update now" }).click();
  await expect(dialog).toBeHidden();

  const bar = page.getByRole("progressbar", { name: "Downloading update" });
  await progress(page, { type: "downloading", received: 1_500_000, total: 3_000_000 });
  await expect(bar).toHaveAttribute("value", "0.5");
  await expect(page.getByText("50%")).toBeVisible();
  await expect(page.getByText("1.5 of 3.0 MB")).toBeVisible();
  // The same download in the settings, and never twice on the screen.
  await page.evaluate(() => window.studio.go("updates"));
  await expect(bar).toHaveCount(1);
  await page.evaluate(() => window.studio.go("studio"));
  await progress(page, { type: "downloading", received: 700_000, total: null });
  await expect(page.getByText("0.7 MB")).toBeVisible();
  await button(page, "Cancel").click();
  expect(await sent(page, "cancel_update")).toBe(1);
  await answer(page, "install_update", false);
  await expect(button(page, "Update now")).toBeVisible();

  await button(page, "Update now").click();
  await progress(page, { type: "installing" });
  await expect(page.getByText(/Installing the update/)).toBeVisible();
  await expect(button(page, "Cancel")).toHaveCount(0);
  await answer(page, "install_update", "refused by the test", true);
  const failed = "The update failed. Nothing changed.";
  await expect(page.getByRole("region", { name: "Updates" }).getByText(failed)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: failed })).toHaveCount(1); // for screen readers
  await button(page, "Try again").click();
  expect(await sent(page, "install_update")).toBe(3);
});

test("remind me later is kept, and the settings still offer the update", async ({ studio: page }) => {
  await program(page);
  await found(page);
  await button(page, "Remind me later").click();
  await expect(page.getByText("Version 9.1.0 available")).toBeHidden();
  const { settings } = await call(page, "load");
  expect(settings.updates.remindMs).toBeGreaterThan(Date.now() + 23 * 3_600_000);
  await program(page);
  await expect(page.locator("main > *").first()).toBeVisible();
  await expect(page.getByText("Version 9.1.0 available")).toBeHidden();
  await page.evaluate(() => window.studio.go("updates"));
  await expect(button(page, "Update now")).toBeVisible();
  await expect(page.getByText("Faster")).toBeVisible();
  // A day later, while the window is open.
  await call(page, "setSettings", { settings: { ...settings, updates: { ...settings.updates, remindMs: Date.now() + 2500 } } });
  await program(page);
  await expect(page.getByText("Version 9.1.0 available")).toBeHidden();
  await expect(page.getByText("Version 9.1.0 available")).toBeVisible();
  await found(page, null);
  await expect(page.getByText("Version 9.1.0 available")).toBeHidden();
});

test("checking by hand says what came out", async ({ studio: page }) => {
  await program(page);
  await page.evaluate(() => window.studio.go("updates"));
  await button(page, "Check for updates").click();
  await answer(page, "check_update", false);
  await expect(page.getByText("You’re up to date.")).toBeVisible();
  await button(page, "Check for updates").click();
  await answer(page, "check_update", "refused by the test", true);
  await expect(page.getByText("Couldn’t check for updates. Try again later.")).toBeVisible();
  // The tray opens the page and checks at once.
  await page.evaluate(() => window.studio.go("studio"));
  await page.evaluate(() => window.studio.go("check-updates"));
  await expect(button(page, "Check for updates")).toBeVisible();
  expect(await sent(page, "check_update")).toBe(3);
  await answer(page, "check_update", false);

  await found(page);
  await expect(button(page, "Update now")).toBeVisible();
  // What was found in one channel says nothing about the other.
  await page.getByRole("radio", { name: "Beta" }).click();
  await expect(button(page, "Update now")).toBeHidden();
  expect((await call(page, "load")).settings.updates.channel).toBe("beta");
});

test("a copy that cannot update itself says so", async ({ studio: page }) => {
  await page.evaluate(() => window.studio.go("updates"));
  await expect(page.getByText("This copy of Presence Studio can’t update itself.")).toBeVisible();
  // Nothing that would do nothing, but a way to a newer copy.
  await expect(button(page, "Check for updates")).toHaveCount(0);
  await expect(button(page, "Open releases")).toBeEnabled();
});
