import type { Page } from "@playwright/test";
import { call, expect, open, openProfiles, test } from "./studio";

/** Large text, forced colours and very large windows. */
const PAGES = [["studio"], ["profiles"], ["templates"], ["automations"], ["apps"], ["settings", "general"], ["settings", "discord"], ["settings", "privacy"], ["settings", "integrations"], ["settings", "updates"], ["settings", "data"], ["settings", "about"]];
const go = async (page: Page, [to, section]: string[]) => {
  await page.evaluate(([to, section]) => (window.studio.go as (page: string, section?: string) => void)(to!, section), [to, section]);
  await page.locator("h1").first().waitFor({ state: "attached" });
  await page.waitForTimeout(150);
};
const size = (page: Page) => page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue("--zoom")) * 100);
const setSize = async (page: Page, textSize: number, url: string) => {
  const { settings } = await call(page, "load");
  await call(page, "setSettings", { settings: { ...settings, appearance: { ...settings.appearance, textSize } } });
  await open(page, url);
};

test("the text size changes with the setting and the keys, and stays", async ({ studio: page, server }) => {
  await go(page, ["settings", "general"]);
  const h = () => page.getByRole("heading", { level: 1 }).evaluate((e) => e.getBoundingClientRect().height);
  const normal = await h();
  await page.getByRole("combobox", { name: "Text size" }).click();
  await expect(page.getByRole("option")).toHaveText([80, 90, 100, 110, 125, 150, 175, 200].map((n) => `${n} %`));
  await page.getByRole("option", { name: "150 %" }).click();
  await expect.poll(h).toBeGreaterThan(normal * 1.4);
  await page.keyboard.press("Control+=");
  await expect.poll(() => size(page)).toBe(175);
  await page.keyboard.press("Control+-");
  await page.keyboard.press("Control+-");
  await expect.poll(() => size(page)).toBe(125);
  await expect.poll(async () => (await call(page, "load")).settings.appearance.textSize).toBe(125);
  await open(page, server.url);
  expect(await size(page)).toBe(125);
  await page.keyboard.press("Control+0");
  await expect.poll(() => size(page)).toBe(100);
});

for (const dir of ["ltr", "rtl"])
  test(`everything can be reached at 200 %, ${dir}`, async ({ studio: page, server }) => {
    test.setTimeout(120_000);
    const app = { id: "spotify", name: "Spotify", keys: [], profile: null, ignored: false, privacy: { hideName: false, hideDetails: false } };
    await call(page, "setApps", { apps: [app] });
    await call(page, "setRules", { rules: [{ id: "", name: "Night", enabled: false, trigger: null, join: "all", conditions: [{ type: "timeBetween", from: 60, to: 600, days: 127 }], action: { type: "pause" }, delayS: 0, cooldownS: 0 }] });
    await setSize(page, 200, `${server.url}&dir=${dir}`);
    for (const to of PAGES) {
      await go(page, to);
      // What is folded away has to fit as well.
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      const lost = await page.evaluate(async () => {
        const out: string[] = [];
        const inside = (r: DOMRect) => r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1;
        // The window buttons are in the title bar, so it must never be cut off or scroll away.
        const bar = document.querySelector("header")!.getBoundingClientRect();
        if (!inside(bar)) out.push("title bar");
        for (const el of document.querySelectorAll<HTMLElement>("button, input, h1, h2, [role=switch], [role=radio], [role=combobox]")) {
          if (!el.getClientRects().length || el.closest(".sr-only, [aria-hidden=true]") || el.matches("input[aria-hidden], input[type=radio], input[type=checkbox]")) continue;
          el.scrollIntoView({ block: "center" });
          const r = el.getBoundingClientRect();
          const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1);
          const hit = document.elementFromPoint(x, r.top + r.height / 2);
          if (!inside(r) && r.height < innerHeight) out.push(`${el.tagName} ${(el.getAttribute("aria-label") ?? el.textContent)?.slice(0, 30)} ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
          else if (r.width && hit && !el.contains(hit) && !hit.contains(el) && !hit.closest("label, li, [data-surface]")) out.push(`covered: ${el.outerHTML.slice(0, 90)} by ${hit.outerHTML.slice(0, 60)}`);
        }
        document.scrollingElement!.scrollTop = 0;
        return out;
      });
      expect(lost, to.join(" ")).toEqual([]);
    }
    // The dialogs with the most in them.
    await go(page, ["automations"]);
    await page.getByRole("button", { name: "Add an automatic switch" }).click();
    const save = page.getByRole("dialog").getByRole("button", { name: "Save" });
    await expect(save).toBeInViewport({ ratio: 1 });
    const box = (await page.getByRole("dialog").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1081);
    expect(box.y + box.height).toBeLessThanOrEqual(721);
  });

test("menus, lists and hints open beside their control at every text size", async ({ studio: page, server }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const textSize of [80, 150, 200])
    for (const dir of ["ltr", "rtl"]) {
      await setSize(page, textSize, `${server.url}&dir=${dir}`);
      const beside = async (name: string, control: ReturnType<Page["locator"]>, popup: ReturnType<Page["locator"]>) => {
        await popup.waitFor();
        await page.waitForTimeout(200);
        const [a, b] = [(await control.boundingBox())!, (await popup.boundingBox())!];
        const where = `${name} ${textSize} ${dir} ${JSON.stringify([a, b])}`;
        const gap = Math.max(b.y - a.y - a.height, a.y - b.y - b.height, b.x - a.x - a.width, a.x - b.x - b.width);
        expect(gap, where).toBeLessThan(18);
        expect(Math.min(b.x, b.y), where).toBeGreaterThanOrEqual(-1);
        expect(b.x + b.width, where).toBeLessThanOrEqual(1441);
        expect(b.y + b.height, where).toBeLessThanOrEqual(1001);
      };
      const more = page.locator("#draft-more");
      await more.scrollIntoViewIfNeeded();
      await more.click();
      await beside("menu", more, page.getByRole("menu"));
      await page.keyboard.press("Escape");
      const insert = page.getByRole("button", { name: "Insert live value" });
      await insert.click();
      await beside("popover", insert, page.getByRole("dialog"));
      await page.keyboard.press("Escape");
      const state = page.getByLabel("Second line", { exact: true });
      await state.fill("");
      await state.fill("{pro");
      await beside("completion", state, page.getByRole("listbox"));
      await go(page, ["settings", "general"]);
      const select = page.getByRole("combobox", { name: "Text size" });
      await select.click();
      await beside("select", select, page.getByRole("listbox"));
      await page.keyboard.press("Escape");
    }
});

test("states can be seen in forced colours", async ({ studio: page, server, browserName }) => {
  test.skip(browserName === "webkit", "WebKit answers the media query, but it does not replace any colour");
  await call(page, "setRules", { rules: ["On", "Off"].map((name) => ({ id: "", name, enabled: name === "On", trigger: null, join: "all", conditions: [{ type: "locked" }], action: { type: "pause" }, delayS: 0, cooldownS: 0 })) });
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  await open(page, server.url);
  const look = (selector: string, pseudo?: string) =>
    page.locator(selector).first().evaluate((e, pseudo) => {
      const s = getComputedStyle(e, pseudo);
      return { background: s.backgroundColor, border: s.borderTopStyle === "none" || s.borderTopWidth === "0px" ? "none" : s.borderTopColor, start: s.borderInlineStartColor };
    }, pseudo);
  const differs = async (chosen: string, other: string) => expect((await look(chosen)).background, chosen).not.toBe((await look(other)).background);
  await differs("[role=radio][data-checked]", "[role=radio]:not([data-checked])");
  await openProfiles(page);
  await differs("[data-row] [aria-pressed=true]", "[data-row] [aria-pressed=false]");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Pages" }).click();
  await page.getByRole("menu").waitFor();
  expect((await look("[role=menu]")).border).not.toBe("none");
  await page.keyboard.press("ArrowDown");
  await differs("[role=menuitem][data-highlighted]", "[role=menuitem]:not([data-highlighted])");
  await page.keyboard.press("Escape");
  await go(page, ["automations"]);
  const on = await look("[role=switch][data-checked]", "::before");
  const off = await look("[role=switch]:not([data-checked])", "::before");
  expect(off.border).not.toBe("none");
  expect(on.background).not.toBe(off.background);
  // No rule is shown now, so no rule has the mark.
  const room = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect((await look("li [data-bar='']")).start).toBe(room);
  await go(page, ["settings", "general"]);
  await differs("header .cut-nav [aria-current]", "header .cut-nav button:not([aria-current])");
  await differs("main nav [aria-current]", "main nav button:not([aria-current])");
  await go(page, ["templates"]);
  await differs("main li [aria-pressed=true]", "main li [aria-pressed=false]");
  expect((await look("main li [aria-pressed=false][data-bar]")).start).toBe(room);
});

test("nothing stretches across a very large window", async ({ studio: page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  for (const to of PAGES) {
    await go(page, to);
    const wide = await page.evaluate(() => Math.max(...[...document.querySelectorAll("main button, main input, main li, main h1")].map((e) => e.getBoundingClientRect().width)));
    expect(wide, to.join(" ")).toBeLessThanOrEqual(1600);
  }
});

test("the editor has no scroll bar while there is room for it", async ({ studio: page }) => {
  for (const [width, height] of [[1080, 720], [1280, 800], [1400, 900], [1920, 1080], [2560, 1440]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    const over = await page.locator(".cut-scroll").evaluate((e) => e.scrollHeight - e.clientHeight);
    expect(over, `${width} × ${height}`).toBeLessThanOrEqual(0);
  }
});
