// Measures how smoothly the packaged window draws: node dev/frames.mjs [folder with the programs]
//
// Own data folder and a stand-in for Discord. Leave the mouse alone while it runs. Windows only.
// The result goes to bench/results/frames.json, or to the folder in PS_RESULTS.
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { open, root, sleep } from "./packaged.mjs";

const { page, call, settings, close } = await open({ bin: resolve(process.argv[2] ?? join(root, "target/dist")) });

/** Time between frames, and tasks over 50 ms, while `act` runs. */
async function record(act) {
  await page.evaluate(() => {
    const w = (window.__frames = { times: [], long: [], id: 0 });
    w.watch = new PerformanceObserver((l) => w.long.push(...l.getEntries().map((e) => Math.round(e.duration))));
    w.watch.observe({ entryTypes: ["longtask"] });
    let before = 0;
    const next = (t) => {
      if (before) w.times.push(t - before);
      before = t;
      w.id = requestAnimationFrame(next);
    };
    w.id = requestAnimationFrame(next);
  });
  await act();
  await sleep(200);
  const { times, long } = await page.evaluate(() => {
    const w = window.__frames;
    cancelAnimationFrame(w.id);
    w.watch.disconnect();
    return { times: w.times, long: w.long };
  });
  const s = times.toSorted((a, b) => a - b);
  const at = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1);
  return { frames: s.length, median_ms: at(0.5), p95_ms: at(0.95), p99_ms: at(0.99), max_ms: at(1), over_16_7_pct: +((100 * times.filter((x) => x > 17.2).length) / s.length).toFixed(2), over_34: times.filter((x) => x > 34).length, long_tasks: long };
}

const result = {};
try {
  const activity = { appId: "", kind: "playing", name: "Atlas", details: "Refactoring the parser", detailsUrl: "", state: "Tests first", stateUrl: "", display: "name", large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [], timer: { type: "elapsed" }, party: null };
  await settings((s) => ({ onboarded: true, appId: "123456789012345678", updates: { ...s.updates, automatic: false } }));
  await call("saveProfile", { profile: { id: "", name: "Coding", icon: "coding", color: "teal", category: "", favorite: false, shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0, activity } });
  await page.reload();
  // 0.1.0 had a row of pages in the title bar. Now they are in its menu, which opens and closes too.
  const old = !(await page.locator(".cut-pages").waitFor().then(() => true, () => false));
  const to = async (name) => {
    if (old) return page.getByRole("navigation").first().getByText(name, { exact: true }).click();
    await page.locator(".cut-pages").click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  const pages = old ? ["Profiles", "Templates", "Automations", "Apps", "Settings", "Studio"] : ["Profiles", "Templates", "Schedules & more", "Linked apps", "Settings", "Studio"];
  for (const p of pages) await to(p), await sleep(500); // Loaded once, as after the first minute of use.
  result["nothing happens"] = await record(() => sleep(2000));
  result["24 page changes"] = await record(async () => {
    for (let i = 0; i < 24; i++) await to(pages[i % 6]), await sleep(60);
  });
  await page.locator(old ? "input[role=combobox], input" : "#edit-name").first().click();
  result["typing 120 letters"] = await record(() => page.keyboard.type("Refactoring the parser once more. ".repeat(4).slice(0, 120), { delay: 25 }));

  const profiles = Array.from({ length: 2000 }, (_, i) => ({ id: `p${i}`, name: `Profile ${i}`, activity: { name: "Atlas", details: "Refactoring the parser", state: "Tests first" } }));
  await call("import", { library: { version: 1, profiles }, replace: true });
  await page.reload();
  await page.locator(old ? "nav" : ".cut-pages").first().waitFor();
  await to("Profiles");
  await sleep(1500);
  const list = await page.locator("main ul").first().boundingBox();
  await page.mouse.move(list.x + 300, list.y + 200);
  result["wheel over 2,000 profiles"] = await record(async () => {
    for (let i = 0; i < 80; i++) await page.mouse.wheel(0, 300), await sleep(20);
  });
  writeFileSync(join(process.env.PS_RESULTS ?? join(root, "bench/results"), "frames.json"), JSON.stringify(result, null, 1) + "\n");
  console.table(result);
} finally {
  await close();
}
process.exit(0);
