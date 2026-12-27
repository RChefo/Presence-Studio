// Looks at the packaged window in the sizes, scalings, themes and states that matter, and checks each one:
//   node dev/packaged-look.mjs <folder> [name]
//
// Real app and engine, made-up profiles, a stand-in for Discord. Windows only. The scaling of the screen is
// simulated: the page gets the pixels and the density that Windows gives it at that setting.
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { PROFILES } from "./look-shots.mjs";
import { open, root, sleep } from "./packaged.mjs";

const out = resolve(process.argv[2] ?? join(root, "target/packaged-look"));
const only = process.argv[3] && new RegExp(process.argv[3]);
mkdirSync(out, { recursive: true });

const none = { appId: "", kind: "playing", name: "", details: "", detailsUrl: "", state: "", stateUrl: "", display: "name", large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [], timer: { type: "none" }, party: null };
const base = { id: "", icon: "custom", color: "teal", category: "", favorite: false, shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0 };
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const photo = readFileSync(join(import.meta.dirname, "look-photo.jpg"));
let bad = 0;

/** One start of the app with its states, so that a few can run side by side. */
async function run(name, options, prepare, shots) {
  shots = shots.filter((s) => !only || only.test(s.name));
  if (!shots.length) return;
  const w = await open(options);
  const { page, settings, size } = w;
  try {
    await settings((s) => ({ onboarded: true, appId: "", detection: { ...s.detection, enabled: true }, updates: { ...s.updates, automatic: false } }));
    const ids = await prepare(w);
    for (const shot of shots) {
      const problems = [];
      const note = (m) => m.type() === "error" && !/404|ERR_/.test(m.text()) && problems.push(m.text().slice(0, 160));
      page.on("console", note);
      try {
        await size(shot.width ?? 1080, shot.height ?? 720, shot.scale ?? 1);
        await settings((s) => ({ appearance: { ...s.appearance, theme: shot.theme ?? "dark", textSize: shot.zoom ?? 100 } }));
        await page.reload();
        await page.locator(".cut-stage, main").first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        await sleep(500);
        await shot.act?.(w, ids);
        await sleep(500);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (wide > 0) problems.push(`${wide} px too wide`);
        if (shot.axe !== false) {
          await page.evaluate(axe);
          problems.push(...(await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] })).violations.map((v) => `${v.id}: ${v.nodes[0].target}`))));
        }
        await page.screenshot({ path: join(out, `${shot.name}.png`) });
      } catch (e) {
        problems.push(e.message.split("\n")[0]);
      }
      page.off("console", note);
      if (problems.length) bad++;
      console.log(problems.length ? "FAIL " : "ok   ", shot.name, problems.join(" | "));
    }
  } catch (e) {
    bad++;
    console.log("FAIL ", name, e.message.split("\n")[0]);
  } finally {
    await w.close();
  }
}

const press = (page, name) => page.getByRole("button", { name, exact: true }).first().click();
const menu = (name) => async ({ page }) => {
  await page.locator(".cut-pages").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};
const profile = (name, then) => async (w, ids) => {
  await menu("Profiles")(w);
  await w.page.getByRole("searchbox").fill(name);
  await w.page.locator("[data-row]", { hasText: name }).first().locator("[data-main]").click();
  await w.page.locator('.cut-proof[aria-busy="false"]').waitFor();
  await then?.(w, ids);
};
const frame = async ({ page }) => {
  await page.locator(".cut-pair [data-slot=large]").click();
  await page.locator(".picture-library input[type=file]").setInputFiles({ name: "sunset.jpg", mimeType: "image/jpeg", buffer: photo });
  await page.locator(".crop-window").waitFor();
};
/** Up to the question. Nothing is agreed to, so nothing is uploaded. */
const consent = async (w) => {
  await frame(w);
  await press(w.page, "Use picture");
  await w.page.locator(".picture-library").waitFor({ state: "detached" });
  await w.page.locator("#go-live").click();
  await w.page.locator(".picture-upload").waitFor();
};
const live = async ({ page }) => {
  await menu("Templates")({ page });
  await page.locator('.gallery [data-row="music"] [data-main]').click();
  await press(page, "Use template");
  await page.locator("#edit-details").fill("{track|Good music} · {time}");
  await page.locator("#edit-details").blur();
  await page.locator('.cut-proof[aria-busy="false"]').waitFor();
};
const found = ({ page }, name) => page.locator("[data-row]", { hasText: name }).first().waitFor();
const template = async ({ page }) => {
  await menu("Templates")({ page });
  await page.locator('.gallery [data-row="music"] [data-main]').click();
};

const save = async (call, [name, icon, a]) => (await call("saveProfile", { profile: { ...base, name, icon, favorite: name === "Coding", activity: { ...none, ...a } } })).id;
const samples = async ({ call }) => {
  const ids = {};
  for (const p of PROFILES) {
    // Made-up addresses of the other script would fail here on purpose only once.
    const a = JSON.parse(JSON.stringify(p[2]).replaceAll("https://pictures.example/album.png", "https://cdn.jsdelivr.net/gh/RChefo/Presence-Studio@art-1/art/music.png"));
    ids[p[0]] = await save(call, [p[0], p[1], a]);
  }
  const privacy = { hideName: false, hideDetails: false };
  await call("setApps", { apps: [{ id: "vscode", name: "Visual Studio Code", keys: [], profile: ids.Coding, ignored: false, privacy }, { id: "figma", name: "Figma", keys: [], profile: ids.Designing, ignored: false, privacy }] });
  const rule = { id: "", name: "", enabled: true, trigger: null, join: "all", conditions: [], delayS: 0, cooldownS: 0 };
  await call("setRules", { rules: [
    { ...rule, enabled: false, conditions: [{ type: "timeBetween", from: 540, to: 1020, days: 31 }, { type: "appActive", app: "vscode" }], action: { type: "activate", profile: ids.Coding } },
    { ...rule, enabled: false, conditions: [{ type: "idleFor", minutes: 15 }], action: { type: "pause" } },
  ] });
  await call("activate", { id: ids.Coding, hold: { type: "untilResumed" } });
  return ids;
};
const both = (name, act, more) => ["dark", "light"].map((theme) => ({ name: `${name}-${theme}`, theme, act, ...more }));
const scales = [100, 125, 150, 175, 200];

await Promise.all([
  run("scaling", {}, samples, [
    ...scales.map((s, i) => ({ name: `scale-${s}`, scale: s / 100, theme: i % 2 ? "light" : "dark", act: profile("Everything") })),
    // Windows keeps the window at its smallest size in its own units, whatever the scaling.
    ...scales.map((s, i) => ({ name: `scale-${s}-smallest`, scale: s / 100, width: 760, height: 520, theme: i % 2 ? "dark" : "light", act: profile("Gaming") })),
    ...both("large", profile("Everything"), { width: 1920, height: 1080 }),
    { name: "text-200-smallest", zoom: 200, width: 760, height: 520, theme: "light", act: profile("Designing") },
    { name: "text-80", zoom: 80, act: profile("Designing") },
  ]),
  run("pages", {}, samples, [
    ...both("live", live),
    ...both("template", template),
    ...both("profiles", menu("Profiles")),
    ...both("settings", ({ page }) => press(page, "Settings")),
    ...both("studio", profile("Coding")),
    { name: "schedules", act: menu("Schedules & more"), theme: "light" },
    { name: "apps", act: menu("Linked apps") },
    { name: "broken", act: profile("Broken picture"), theme: "light" },
    { name: "no-picture", act: profile("No picture") },
    { name: "live-smallest", act: live, width: 760, height: 520 },
    ...both("upload", profile("Designing", frame)),
    ...both("consent", profile("Designing", consent)),
    { name: "upload-smallest", act: profile("Designing", frame), width: 760, height: 520, theme: "light" },
    { name: "upload-200", act: profile("Designing", frame), width: 760, height: 520, zoom: 200 },
  ]),
  run("closed", { discord: false }, samples, [
    ...both("offline", profile("Gaming")),
    { name: "offline-smallest", act: profile("Gaming"), width: 760, height: 520 },
  ]),
  run("empty", {}, async () => ({}), [...both("empty", menu("Profiles")), { name: "empty-studio" }]),
  run("first", {}, async () => ({}), both("first", async ({ page, settings }) => {
    await settings(() => ({ onboarded: false }));
    await page.reload();
    await page.getByRole("button", { name: /^Open the studio/ }).waitFor();
  })),
  run("many", {}, async ({ call }) => {
    for (let i = 1; i <= 2000; i++) await save(call, [`Profile ${i}`, ["coding", "music", "gaming", "studying"][i % 4], { name: `Activity ${i}` }]);
    return {};
  }, [{ name: "many", act: async (w) => (await menu("Profiles")(w), found(w, "Profile ")) }, { name: "many-search", theme: "light", act: async (w) => {
    await menu("Profiles")(w);
    await w.page.getByRole("searchbox").fill("1999");
    await found(w, "Profile 1999");
  } }]),
]);
process.exit(bad ? 1 : 0);
