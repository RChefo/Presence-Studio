import { readFileSync } from "node:fs";
import { call, expect, goLive, open, openProfiles, output, pane, test } from "./studio";

declare const axe: { run: (root: Document, options: object) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> };
const PAGES = ["studio", "profiles", "templates", "automations", "apps", "general", "discord", "privacy", "integrations", "updates", "data", "about"];
const rules = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

for (const theme of ["dark", "light"] as const)
  test(`no page has a detectable barrier, ${theme}`, async ({ studio: page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.addScriptTag({ content: readFileSync("node_modules/axe-core/axe.min.js", "utf8") });
    const scan = async (where: string) => {
      const found = await page.evaluate(async (runOnly) => (await axe.run(document, { runOnly })).violations.map((v) => `${v.id}: ${v.nodes[0]!.html.slice(0, 200)}`), rules);
      expect(found, where).toEqual([]);
    };
    // Load the code of every page first.
    for (const name of PAGES) {
      await page.evaluate((n) => window.studio.go(n), name);
      await page.waitForTimeout(150);
    }
    for (const name of PAGES) {
      await page.evaluate((n) => window.studio.go(n), name);
      await page.locator("h1").first().waitFor({ state: "attached" });
      await page.waitForTimeout(250);
      await scan(name);
    }
    await call(page, "updateFound", { update: { version: "9.0.0", notes: "## New\n* **One**\n* `Two`", date: "2026-12-25" } });
    for (const name of ["studio", "updates"]) {
      await page.evaluate((n) => window.studio.go(n), name);
      await page.waitForTimeout(250);
      await scan(`${name} with an update`);
    }
    await page.evaluate(() => window.studio.go("studio"));
    await page.getByRole("button", { name: "What’s new" }).click();
    await page.waitForTimeout(250);
    await scan("changelog");
    await page.keyboard.press("Escape");
    await call(page, "updateFound", { update: null });
    await page.evaluate(() => window.studio.go("automations"));
    await page.getByRole("button", { name: "Every evening" }).click();
    await page.waitForTimeout(250);
    await scan("rule");
    // What nobody sees yet is dimmed, but it can still be read.
    await page.keyboard.press("Escape");
    const [first] = (await call(page, "load")).library.profiles;
    await call(page, "activate", { id: first.id, hold: null });
    await page.evaluate(() => window.studio.go("studio"));
    await expect(output(page)).toHaveText("First is on Discord.", { useInnerText: true, timeout: 25_000 });
    for (const name of ["timer", "buttons", "party", "more"] as const) {
      await pane(page, name);
      await page.waitForTimeout(250);
      await scan(name);
      await page.keyboard.press("Escape");
    }
    await openProfiles(page);
    await page.waitForTimeout(250);
    await scan("profiles of the studio");
    await page.keyboard.press("Escape");
    await page.locator(".cut-signal").click();
    await expect(page.getByRole("dialog").getByText("One")).toBeVisible();
    await page.waitForTimeout(250);
    await scan("output");
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.studio.set({ state: { ...window.studio.get().state, confirmed: false, connection: { type: "searching" } } }));
    await page.waitForTimeout(300);
    await scan("not seen yet");
  });

for (const [width, height] of [[1080, 720], [760, 520], [1920, 1080]] as const)
  test(`nothing is cut off at ${width} × ${height}, in both directions`, async ({ studio: page, server }) => {
    await page.setViewportSize({ width, height });
    for (const dir of ["ltr", "rtl"]) {
      await open(page, `${server.url}&dir=${dir}`);
      for (const name of PAGES) {
        await page.evaluate((n) => window.studio.go(n), name);
        await page.waitForTimeout(60);
        const wide = await page.evaluate(() => {
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("button, input, h1, h2, [role=switch], section")) {
            const r = el.getBoundingClientRect();
            if (r.width && (r.left < -1 || r.right > innerWidth + 1)) out.push(`${el.tagName} ${el.textContent?.slice(0, 30)} ${Math.round(r.left)}..${Math.round(r.right)}`);
          }
          return out;
        });
        expect(wide, `${dir} ${name}`).toEqual([]);
      }
    }
  });

test("works without motion", async ({ studio: page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await goLive(page).click();
  const moving = await page.evaluate(() => document.getAnimations().filter((a) => Number(a.effect?.getComputedTiming().duration) > 1).map((a) => (a as CSSTransition).transitionProperty ?? "animation"));
  expect(moving.filter((p) => ["translate", "scale", "transform", "animation"].includes(p))).toEqual([]);
  await expect(page.getByRole("button", { name: "This is live" })).toBeVisible();
});

test("the whole way by keyboard: write, go live, pause", async ({ studio: page }) => {
  await page.getByLabel("First line", { exact: true }).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("By keyboard");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("button", { name: "This is live" })).toBeVisible();
  // Every stop on the way has to show where the focus is.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const seen = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const s = getComputedStyle(el);
      return el === document.body || s.outlineStyle !== "none" || s.boxShadow !== "none" ? "" : el.outerHTML.slice(0, 200);
    });
    expect(seen).toBe("");
  }
  expect((await call(page, "load")).state.confirmed).toBe(true);
});

test("the drawing fills its side of the first page", async ({ empty: page }) => {
  await page.locator(".work-sample").waitFor();
  const gaps = await page.evaluate(() => {
    const [side, scene, card] = [".work-sample", ".work-sample .cut-scene", ".work-sample [data-discord], .work-sample .relative"].map((s) => document.querySelector(s)!.getBoundingClientRect());
    return { scene: [scene!.left - side!.left, scene!.top - side!.top, side!.right - scene!.right, side!.bottom - scene!.bottom], card: Math.min(card!.left - side!.left, card!.top - side!.top, side!.right - card!.right, side!.bottom - card!.bottom) };
  });
  for (const gap of gaps.scene) expect(gap).toBeLessThanOrEqual(1);
  expect(gaps.card).toBeGreaterThanOrEqual(0);
});
