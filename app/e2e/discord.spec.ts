/**
 * The preview against the numbers in docs/research/discord-rendering.md. This proves that our
 * card has these measurements. It says nothing about the real
 * client on a given computer, which only a screenshot of it can show.
 */
import { expect, type Page, test } from "@playwright/test";
import { address } from "../playwright.config";

const url = `${new URL(address).origin}/dev/discord.html`;
const boxes = (page: Page, id: string, ...parts: string[]) =>
  page.locator(`#${id} .dc-card`).evaluate((card, selectors) => {
    const o = card.getBoundingClientRect();
    return Object.fromEntries(selectors.map((s) => {
      const r = (s === "card" ? card : card.querySelector(s))!.getBoundingClientRect();
      return [s, [r.x - o.x, r.y - o.y, r.width, r.height].map((n) => Math.round(n * 100) / 100)];
    }));
  }, parts);

test.beforeEach(async ({ page }) => {
  await page.goto(url);
  await page.locator("#onyx-list").waitFor();
  await page.evaluate(() => document.fonts.ready);
});

test("the card has Discord's measurements", async ({ page }) => {
  const parts = ["card", ".dc-head", ".dc-art", ".dc-small", ".dc-details", ".dc-badges", "[data-part='buttons.0']", "[data-part='buttons.1']"];
  expect(await boxes(page, "dark-full", ...parts)).toEqual({
    card: [0, 0, 268, 184],
    ".dc-head": [8, 8, 252, 16],
    ".dc-art": [8, 32, 60, 60],
    ".dc-small": [48, 72, 24, 24],
    ".dc-details": [76, 35, 184, 54],
    ".dc-badges": [76, 73, 184, 16],
    "[data-part='buttons.0']": [8, 104, 252, 32],
    "[data-part='buttons.1']": [8, 144, 252, 32],
  });
  expect((await boxes(page, "dark-me", "card")).card).toEqual([0, 0, 268, 100]);
  // The light theme has a line around the card.
  expect((await boxes(page, "light-full", "card")).card).toEqual([0, 0, 268, 186]);
});

test("the full profile and the member list have their own measurements", async ({ page }) => {
  expect(await boxes(page, "dark-profile", ".dc-art", ".dc-small")).toEqual({ ".dc-art": [12, 36, 100, 100], ".dc-small": [84, 108, 32, 32] });
  const row = await page.locator("#dark-list .dc-member").boundingBox();
  expect([row!.width, row!.height]).toEqual([248, 42]);
  await expect(page.locator("#dark-list .dc-doing")).toHaveText("Example Game");
  await expect(page.locator("#dark-listDetails .dc-doing")).toHaveText("Ranked: Control Point");
});

test("long texts are cut in one line on the card and wrap in the full profile", async ({ page }) => {
  for (const part of ["name", "details", "state"]) {
    const line = page.locator(`#dark-long [data-part=${part}]`);
    expect(await line.evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === "ellipsis")).toBe(true);
  }
  expect(await page.locator("#dark-profile .dc-title").evaluate((e) => getComputedStyle(e).whiteSpace)).toBe("normal");
});

test("Arabic stays in Discord's left-to-right card", async ({ page }) => {
  const state = page.locator("#dark-arabic [data-part=details]");
  expect(await state.evaluate((e) => [getComputedStyle(e).direction, getComputedStyle(e).textAlign])).toEqual(["ltr", "left"]);
});

test("colours are Discord's in all four themes", async ({ page }) => {
  const colours = (theme: string) => page.locator(`#${theme}-full`).evaluate((e) => {
    const c = (s: string, p: "color" | "backgroundColor") => getComputedStyle(e.querySelector(s)!)[p];
    return [c(".dc-popout", "backgroundColor"), c(".dc-card", "backgroundColor"), c(".dc-title", "color"), c("[data-part=party]", "color"), c("[data-part=timer]", "color")];
  });
  expect(await colours("dark")).toEqual(["rgb(36, 36, 41)", "rgb(44, 45, 50)", "rgb(239, 239, 241)", "rgb(171, 172, 178)", "rgb(94, 180, 121)"]);
  expect(await colours("light")).toEqual(["rgb(255, 255, 255)", "rgb(255, 255, 255)", "rgb(46, 46, 52)", "rgb(89, 90, 99)", "rgb(1, 113, 58)"]);
  expect(await colours("ash")).toEqual(["rgb(57, 58, 65)", "rgb(63, 64, 72)", "rgb(243, 243, 244)", "rgb(197, 198, 202)", "rgb(126, 203, 148)"]);
  expect(await colours("onyx")).toEqual(["rgb(10, 10, 12)", "rgb(23, 24, 27)", "rgb(212, 213, 216)", "rgb(150, 151, 158)", "rgb(65, 160, 99)"]);
});
