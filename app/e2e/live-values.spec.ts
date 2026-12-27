import { expect, test } from "./studio";

test("a template opens with its card and readable words before editing", async ({ studio: page }) => {
  await page.evaluate(() => window.studio.go("templates"));
  await page.locator('.gallery [data-row="gaming"] [data-main]').click();
  const use = page.getByRole("button", { name: "Use template", exact: true });
  await expect(use).toBeVisible();
  // Check the first commit. Waiting for a visible card would miss a flash of the loading box.
  const first = page.evaluate(() => new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const proof = document.querySelector(".cut-proof");
      if (!proof) return;
      observer.disconnect();
      resolve({
        card: !!proof.querySelector("[data-part]"),
        loading: !!proof.querySelector('[role="status"]'),
        staleHit: !!proof.querySelector("[inert]") && !!proof.querySelector(".cut-hit"),
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }));
  await use.click();
  expect(await first).toEqual({ card: true, loading: false, staleHit: false });
  await expect(page.locator(".cut-work h1")).toBeFocused();
  const line = page.locator('.cut-line[data-line="name"]');
  const field = line.locator("input");
  await expect(field).toHaveValue("{application|Moss & Ember}");
  await expect(line.locator(".live-paper")).toHaveText("App name");
  await expect(line.locator(".live-paper")).toBeVisible();
  await expect(page.locator(".cut-proof")).toHaveAttribute("aria-busy", "false");
  const position = () => field.evaluate((el) => {
    const desk = el.closest(".cut-desk")!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return [Math.round(box.top - desk.top), box.height, box.width];
  });
  const before = await position();
  await field.focus();
  await expect(line.locator(".live-paper")).toBeHidden();
  await expect(line.locator(".live-explain")).toBeVisible();
  await expect(field).toHaveAccessibleDescription(/App name.*Moss & Ember/);
  expect(await position()).toEqual(before);
});

test("live values respect escaped braces, literal names and an empty fallback", async ({ studio: page }) => {
  const line = page.locator('.cut-line[data-line="details"]');
  const field = line.locator("input");
  const raw = "At {{time}} {unknown} {time} by {artist|}";
  await field.fill(raw);
  await field.press("End");
  await expect(line.locator(".live-explain")).toContainText("leave this part blank");
  await field.blur();
  await expect(field).toHaveValue(raw);
  await expect(line.locator("[data-marks]")).toHaveText("At {time} {unknown} Time by Artist");
  await expect(line.locator(".live-paper")).toHaveText(["Time", "Artist"]);
});
