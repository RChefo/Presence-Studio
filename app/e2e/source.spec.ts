import { call, expect, open, test } from "./studio";

/** Somebody who builds Presence Studio from its source brings a Discord application. Nobody else has to. */
test.use({ source: true });

test("without an application of its own, the first run asks for one", async ({ empty: page }) => {
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Application ID").fill("123");
  await expect(page.getByText("An application ID is a number with 17 to 20 digits.")).toBeVisible();
  await page.getByLabel("Application ID").fill("123456789012345678");
  await page.getByRole("button", { name: "Open the studio" }).click();
  await expect(page.locator(".cut-switcher")).toHaveText("Gaming");
  expect((await call(page, "load")).settings).toMatchObject({ onboarded: true, appId: "123456789012345678" });
});

test("the first run goes on where it was", async ({ empty: page, server }) => {
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // What the step is for has the weight, and going on without it does not.
  const weight = async (name: string) => {
    await page.mouse.move(5, 300);
    return page.getByRole("button", { name }).evaluate((e) => getComputedStyle(e).backgroundColor);
  };
  const strong = await weight("Open the Developer Portal");
  expect(await weight("I will do this later")).not.toBe(strong);
  await page.getByLabel("Application ID").fill("123456789012345679");
  await expect(page.getByText("Connected as", { exact: false })).toBeVisible({ timeout: 25_000 });
  await expect.poll(() => weight("Open the studio")).toBe(strong);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Reading" }).click();
  await open(page, server.url);
  await expect(page.getByRole("button", { name: "Reading" })).toHaveAttribute("aria-pressed", "true");
});
