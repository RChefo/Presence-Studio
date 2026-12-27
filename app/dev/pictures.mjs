// Takes the pictures and films the demo for the README, in the real window of the packaged app:
//   node dev/package.mjs && cargo build -p presence-discord --example mock && node dev/pictures.mjs pictures (or compare, demo)
//
// It has its own data folder and a stand-in for Discord. Windows only. Needs ffmpeg and ImageMagick.
// The pointer in the demo is drawn by this script, everything else is the app.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PROFILES } from "./look-shots.mjs";
import { open, root, sleep } from "./packaged.mjs";

const only = process.argv[2] ?? "pictures";
const out = join(root, "docs/images");
const work = join(root, "target/pictures");
mkdirSync(out, { recursive: true });
mkdirSync(work, { recursive: true });

const { page, cdp, call, settings, size, close } = await open({ user: "mira" });
const none = { appId: "", kind: "playing", name: "", details: "", detailsUrl: "", state: "", stateUrl: "", display: "name", large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [], timer: { type: "none" }, party: null };
const art = (name) => ({ src: `https://cdn.jsdelivr.net/gh/RChefo/Presence-Studio@art-1/art/${name}.png`, text: "", url: "" });
const shown = PROFILES.filter(([name]) => ["Coding", "Designing", "Studying", "Gaming", "Music", "Streaming"].includes(name));
const web = (name) => (name === "Music" ? { large: art("music"), small: { src: "", text: "", url: "" } } : {});

const ready = () => page.locator(".cut-stage, main").first().waitFor();
const theme = async (scheme) => {
  await settings((s) => ({ appearance: { ...s.appearance, theme: scheme } }));
  await page.reload();
  await ready();
  await page.evaluate(() => document.fonts.ready);
  await sleep(900);
};
const menu = async (name) => {
  await page.locator(".cut-pages").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  await page.mouse.move(540, 718);
  await sleep(700);
};
const shot = async (name) => {
  const png = join(work, `${name}.png`);
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "88", "-define", "webp:method=6", join(out, `${name}.webp`)]);
  console.log(name);
};
/** The preview alone, cut out of the page, so that the pictures show the app's own card. */
const cut = async (file, scheme) => {
  const clip = await page.evaluate(() => {
    const card = document.querySelector(".cut-proof .dc").cloneNode(true);
    const sheet = document.createElement("div");
    sheet.id = "cut-sheet";
    sheet.style.cssText = "position:fixed;left:40px;top:40px;z-index:99999";
    for (const x of card.querySelectorAll(".dc-popout")) x.style.boxShadow = "none";
    sheet.append(card);
    document.body.append(sheet);
    for (const x of document.body.children) if (x !== sheet) x.style.visibility = "hidden";
    document.documentElement.style.background = document.body.style.background = "transparent";
    const b = (card.querySelector(".dc-popout, .dc-list") ?? card).getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  });
  await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } });
  await cdp.send("Emulation.setDefaultBackgroundColorOverride", {});
  await page.evaluate(() => {
    document.querySelector("#cut-sheet").remove();
    for (const x of document.body.children) x.style.visibility = "";
    document.documentElement.style.background = document.body.style.background = "";
  });
  const png = join(work, `card-${file}-${scheme}.png`);
  writeFileSync(png, Buffer.from(data, "base64"));
  execFileSync("magick", [png, "-quality", "92", join(out, `card-${file}-${scheme}.webp`)]);
  console.log(`card-${file}-${scheme}`, clip.width, clip.height);
};
const profile = (name) => page.locator("[data-row]", { hasText: name }).first().locator("[data-main]").click();

try {
  await settings((s) => ({ onboarded: true, appId: "", detection: { ...s.detection, enabled: true }, updates: { ...s.updates, automatic: false } }));
  const ids = {};
  for (const [name, icon, a] of only === "demo" ? shown.filter(([name]) => name !== "Gaming") : shown)
    ids[name] = (await call("saveProfile", { profile: { id: "", name, icon, color: "teal", category: "", favorite: name === "Coding", shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0, activity: { ...none, ...a, ...web(name) } } })).id;

  if (only === "pictures") {
    const privacy = { hideName: false, hideDetails: false };
    await call("setApps", { apps: [
      { id: "vscode", name: "Visual Studio Code", keys: [], profile: ids.Coding, ignored: false, privacy },
      { id: "figma", name: "Figma", keys: [], profile: ids.Designing, ignored: false, privacy: { ...privacy, hideDetails: true } },
      { id: "custom:keepass.exe", name: "KeePass", keys: ["keepass.exe"], profile: null, ignored: true, privacy },
    ] });
    const rule = { id: "", name: "", enabled: true, trigger: null, join: "all", conditions: [], delayS: 0, cooldownS: 0 };
    await call("setRules", { rules: [
      { ...rule, conditions: [{ type: "timeBetween", from: 540, to: 1020, days: 31 }, { type: "appActive", app: "vscode" }], action: { type: "activate", profile: ids.Coding } },
      { ...rule, name: "Evenings", conditions: [{ type: "timeBetween", from: 1140, to: 60, days: 127 }], action: { type: "rotate", profiles: [ids.Gaming, ids.Music], minutes: 20, order: "random" } },
      { ...rule, enabled: false, conditions: [{ type: "idleFor", minutes: 15 }], action: { type: "pause" } },
    ] });
    await call("activate", { id: ids.Coding, hold: { type: "untilResumed" } });
    await size(1080, 720, 2);
    for (const scheme of ["dark", "light"]) {
      await theme(scheme);
      await menu("Profiles");
      await shot(`profiles-${scheme}`);
      await profile("Designing");
      await sleep(600);
      await page.evaluate(() => document.activeElement.blur());
      await sleep(500);
      await shot(`studio-${scheme}`);
      await page.getByRole("button", { name: "Change picture", exact: true }).first().click();
      await sleep(700);
      await shot(`picture-${scheme}`);
      // Framing is local. Nothing is uploaded for these pictures.
      await page.locator(".picture-library input[type=file]").setInputFiles({ name: "sunset.jpg", mimeType: "image/jpeg", buffer: readFileSync(join(import.meta.dirname, "look-photo.jpg")) });
      await page.locator(".crop-window").waitFor();
      await page.locator(".picture-library input[type=range]").fill("1.3");
      for (let i = 0; i < 4; i++) await page.locator(".crop-window").press("ArrowLeft");
      await page.evaluate(() => document.activeElement.blur());
      await sleep(500);
      await shot(`upload-${scheme}`);
      console.log(await page.locator(".picture-library").evaluate((el) => { const b = el.getBoundingClientRect(); return `${b.x} ${b.y} ${b.width} ${b.height} radius ${getComputedStyle(el).borderRadius}`; }));
      await page.keyboard.press("Escape");
      await menu("Templates");
      await shot(`templates-${scheme}`);
      await menu("Schedules & more");
      await shot(`automatic-${scheme}`);
    }
  }

  if (only === "compare") {
    // What Discord shows for an app by itself, and what a profile makes of it.
    const { profiles } = (await call("load")).library;
    const coding = profiles.find((p) => p.id === ids.Coding);
    const now = Date.now();
    const timer = { type: "custom", start: now - 4_337_000, end: null };
    await call("saveProfile", { profile: { ...coding, activity: { ...coding.activity, timer } } });
    await call("saveProfile", { profile: { ...coding, id: "", name: "Plain", favorite: false, activity: { ...none, name: "Visual Studio Code", timer } } });
    await size(1080, 720, 3);
    for (const scheme of ["dark", "light"]) {
      await theme(scheme);
      await page.evaluate((now) => (Date.now = () => now), now);
      for (const [file, name] of [["before", "Plain"], ["after", "Coding"]]) {
        await menu("Profiles");
        await profile(name);
        await sleep(900);
        await cut(file, scheme);
      }
    }
  }

  if (only === "demo") {
    // Films template, words, picture and going live.
    await size(960, 640, 1);
    await theme("dark");
    await menu("Templates");
    await page.evaluate(() => {
      const p = document.createElement("div");
      p.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M4 2l15 12-7 1 4 8-3 1.500-4-8-5 5z" fill="#fff" stroke="#141122" stroke-width="1.500" stroke-linejoin="round"/></svg>';
      p.style.cssText = "position:fixed;left:-4px;top:-2px;z-index:99999;pointer-events:none;transform:translate(700px,560px)";
      document.body.append(p);
      addEventListener("mousemove", (e) => (p.style.transform = `translate(${e.clientX}px,${e.clientY}px)`), true);
    });
    rmSync(join(work, "demo"), { recursive: true, force: true });
    mkdirSync(join(work, "demo"));
    const frames = [];
    cdp.on("Page.screencastFrame", (f) => {
      frames.push([f.metadata.timestamp, f.data]);
      cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    await page.mouse.move(700, 560);
    await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
    let at = [700, 560];
    /** Moves the way a hand does, fast first and slow at the end. */
    const hand = async (target, press = true) => {
      const b = await target.boundingBox();
      const to = [b.x + Math.min(b.width / 2, 220), b.y + b.height / 2];
      const steps = 22;
      for (let i = 1; i <= steps; i++) {
        const k = 1 - (1 - i / steps) ** 3;
        await page.mouse.move(at[0] + (to[0] - at[0]) * k, at[1] + (to[1] - at[1]) * k);
        await sleep(16);
      }
      at = to;
      await sleep(180);
      if (press) await page.mouse.click(...to);
    };
    const type = async (text) => {
      await page.keyboard.press("Control+A");
      await sleep(250);
      for (const c of text) await page.keyboard.type(c), await sleep(42);
    };
    await sleep(700);
    await hand(page.locator("[data-row]", { hasText: "Gaming" }).first().locator("[data-main]"));
    await sleep(900);
    await hand(page.getByRole("button", { name: "Use template", exact: true }));
    // The finished scene stands still for a moment before anything is typed.
    await page.locator('.cut-proof[aria-busy="false"]').waitFor();
    await sleep(1200);
    await hand(page.locator("#edit-name"));
    await type("Fern & Flint");
    await hand(page.locator("#edit-details"));
    await type("Opening the north gate");
    await sleep(500);
    await hand(page.getByRole("button", { name: "Replace · Picture", exact: true }).first());
    await sleep(700);
    await hand(page.locator("[role=dialog]").getByRole("radio", { name: "Artwork", exact: true }));
    await sleep(700);
    await hand(page.locator("[role=dialog]").getByRole("button", { name: "custom", exact: true }).first());
    await sleep(900);
    const use = page.locator("[role=dialog]").getByRole("button", { name: /^(Use|Done|Choose)/ }).last();
    if (await use.isVisible().catch(() => false)) await hand(use);
    await sleep(900);
    await hand(page.locator("#go-live"));
    // Two seconds of what counts: Discord has confirmed it.
    await page.getByText(/is on Discord\./).first().waitFor();
    await sleep(2300);
    await cdp.send("Page.stopScreencast");
    const end = Math.max(frames.at(-1)[0], Date.now() / 1000);
    const list = frames.map(([t, data], i) => {
      const name = `${String(i).padStart(5, "0")}.png`;
      writeFileSync(join(work, "demo", name), Buffer.from(data, "base64"));
      return `file '${name}'\nduration ${((frames[i + 1]?.[0] ?? end) - t).toFixed(4)}`;
    });
    writeFileSync(join(work, "demo/list.txt"), `${list.join("\n")}\nfile '${String(frames.length - 1).padStart(5, "0")}.png'\n`);
    const ffmpeg = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-i", join(work, "demo/list.txt"), ...a]);
    ffmpeg("-filter_complex", "fps=20,split[a][b];[a]palettegen=max_colors=224:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", join(out, "demo.gif"));
    console.log(`demo: ${frames.length} frames, ${(end - frames[0][0]).toFixed(1)} s`);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
  await page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
} finally {
  await close();
}
process.exit();
