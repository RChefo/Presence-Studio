// Tries packages on a clean system, the way a person gets them:
//   node bench/release/check.mjs install <folder> <version> [deb|rpm|appimage]     packages that were just built
//   node bench/release/check.mjs update <old version> <new version> [deb|rpm|appimage]
//
// `update` takes the old package from the real releases on GitHub, installs it, and lets it find, download,
// check and install the new one by itself. Nothing stands in for GitHub. Discord is a stand-in.
//
// It installs and removes Presence Studio and its data, so it only runs with PS_THROWAWAY=1, which the
// workflows and the test machine set. Pictures go into the folder PS_OUT.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createConnection, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

if (process.env.PS_THROWAWAY !== "1") throw new Error("Only for a throwaway system: it removes Presence Studio and its data. Set PS_THROWAWAY=1 there");
const [mode, first, version, kind = process.platform === "linux" ? "deb" : "app"] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const windows = process.platform === "win32";
const mac = process.platform === "darwin";
const releases = "https://github.com/RChefo/Presence-Studio/releases";
const out = resolve(process.env.PS_OUT ?? "target/release-check");
const temp = join(tmpdir(), "ps-check");
rmSync(temp, { recursive: true, force: true });
for (const d of [out, temp]) mkdirSync(d, { recursive: true });

let bad = 0;
const check = (ok, what, detail = "") => {
  console.log(ok ? "ok   " : "FAIL ", what, detail);
  if (!ok) bad++;
  return ok;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await test()) return true;
  return false;
};
const run = (program, args = []) => execFileSync(program, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
// The test looks into the window through a port of WebView2. With administrator rights, which the machines of
// GitHub always give, WebView2 takes that only from the settings of the machine and not from the environment.
if (windows && run(join(process.env.SystemRoot, "System32/whoami.exe"), ["/groups"]).includes("S-1-16-12288"))
  run("reg", ["add", "HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments", "/v", "presence-studio.exe", "/t", "REG_SZ", "/d", "--remote-debugging-port=9222", "/f"]);
const quiet = (program, args) => {
  try {
    return run(program, args);
  } catch {
    return "";
  }
};
const root = (...args) => (process.getuid() === 0 ? run(args[0], args.slice(1)) : run("sudo", args));
const go = (program, args = []) => spawn(program, args, { detached: true, stdio: "ignore", env: { ...process.env, ...(windows && { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9222" }) } }).unref();

// Where things are once they are installed.
const image = join(homedir(), "Presence Studio.AppImage");
const place = windows ? join(process.env.LOCALAPPDATA, "Presence Studio") : mac ? "/Applications/Presence Studio.app/Contents/MacOS" : "/usr/bin";
const data = windows ? join(process.env.LOCALAPPDATA, "io.github.rchefo.presence-studio") : mac ? join(homedir(), "Library/Application Support/Presence Studio") : join(homedir(), ".local/share/presence-studio");
const exe = windows ? ".exe" : "";
const studio = kind === "appimage" ? image : join(place, `presence-studio${exe}`);
const [engine, engineArgs] = kind === "appimage" ? [image, ["--engine"]] : [join(place, `presence-engine${exe}`), []];

// ---- Discord: accepts the connection of the engine where the real client would, and keeps what it is told.
const told = [];
const socketFolder = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || "/tmp";
const socket = windows ? "\\\\.\\pipe\\discord-ipc-0" : join(socketFolder, "discord-ipc-0");
if (!windows) rmSync(socket, { force: true });
createServer((peer) => {
  const say = (body) => {
    const text = Buffer.from(JSON.stringify(body));
    const head = Buffer.alloc(8);
    head.writeUInt32LE(1, 0);
    head.writeUInt32LE(text.length, 4);
    if (peer.writable) peer.write(Buffer.concat([head, text]));
  };
  let rest = Buffer.alloc(0);
  peer.on("error", () => {});
  peer.on("data", (d) => {
    rest = Buffer.concat([rest, d]);
    while (rest.length >= 8 && rest.length >= 8 + rest.readUInt32LE(4)) {
      const size = rest.readUInt32LE(4);
      const op = rest.readUInt32LE(0);
      const body = JSON.parse(rest.subarray(8, 8 + size).toString("utf8"));
      rest = rest.subarray(8 + size);
      if (op === 0) {
        told.push("connected");
        say({ cmd: "DISPATCH", evt: "READY", data: { v: 1, user: { id: "1", username: "tester" } } });
      } else if (op === 1) {
        told.push(body.args?.activity ?? null);
        say({ cmd: body.cmd, evt: null, nonce: body.nonce, data: body.args?.activity ?? null });
      }
    }
  });
}).listen(socket).unref();
const connections = () => told.filter((t) => t === "connected").length;
/** What Discord shows since the engine connected last. */
const shown = () => told.slice(told.lastIndexOf("connected") + 1).at(-1) ?? null;

// ---- The engine and the processes.
const ask = (method, params) =>
  new Promise((yes, no) => {
    const s = createConnection(readFileSync(join(data, "endpoint"), "utf8").trim());
    let rest = "";
    s.setTimeout(5000, () => s.destroy(new Error("no answer")));
    s.on("error", no).on("data", (d) => {
      rest += d;
      for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) {
        const v = JSON.parse(rest.slice(0, i));
        if (v.id === 1) (s.destroy(), v.err || v.error ? no(new Error(JSON.stringify(v.err ?? v.error))) : yes(v.ok));
      }
    });
    s.write(`${JSON.stringify({ protocol: 1, role: "helper", name: "Test" })}\n${JSON.stringify({ id: 1, method, params })}\n`);
  });
const load = () => ask("load").catch(() => null);
function processes() {
  if (windows) {
    const list = quiet("powershell", ["-NoProfile", "-Command", `ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${place}\\*' -or $_.ExecutablePath -like '${data}\\update\\*' } | Select-Object Name, ProcessId)`]);
    return JSON.parse(list || "[]").map((p) => ({ name: p.Name.replace(".exe", ""), pid: p.ProcessId }));
  }
  // Z: it has ended, and only its number waits to be read. Containers have nobody who reads it.
  return quiet("ps", ["-axo", "pid=,stat=,comm="]).split("\n").map((l) => /^\s*(\d+)\s+[^Z\s]\S*\s+(.*)$/.exec(l)).filter(Boolean)
    // Linux shortens the names of processes to 15 letters.
    .map(([, pid, path]) => ({ pid: Number(pid), name: /presence-engine/.test(path) ? "presence-engine" : /presence-studio?$|presence-studi/.test(path) ? "presence-studio" : "" }))
    .filter((p) => p.name);
}
const names = () => [...new Set(processes().map((p) => p.name))].sort().join();
const quit = async () => {
  quiet(engine, [...engineArgs, "--quit"]);
  await until(() => processes().length === 0, 15_000);
};
const versions = () => (kind === "appimage" ? [run(studio, ["--version"]), run(engine, [...engineArgs, "--version"])] : ["studio", "engine", "bridge"].map((p) => run(join(place, `presence-${p}${exe}`), ["--version"])));

// ---- The window.
let page;
async function attach() {
  const kit = join(import.meta.dirname, "playwright-core");
  const { chromium } = existsSync(kit) ? require(kit) : createRequire(join(import.meta.dirname, "../../app/package.json"))("@playwright/test");
  // The port answers a moment before the page exists.
  page = undefined;
  await until(async () => {
    const browser = await chromium.connectOverCDP("http://127.0.0.1:9222").catch(() => undefined);
    page = browser?.contexts()[0]?.pages()[0];
    if (browser && !page) await browser.close();
    return page;
  }, 60_000);
  if (!page) throw new Error("the window did not open");
  page.setDefaultTimeout(20_000);
  await page.locator("button").first().waitFor();
  return page;
}
/** Position and size of the window, or null. */
function frame() {
  if (mac) {
    const [x, y, width, height] = quiet(swift("window"), []).split(" ").map(Number);
    return height ? { x, y, width, height } : null;
  }
  const id = quiet("xdotool", ["search", "--onlyvisible", "--name", "^Presence Studio$"]).split("\n")[0];
  if (!id) return null;
  const at = Object.fromEntries(quiet("xdotool", ["getwindowgeometry", "--shell", id]).split("\n").map((l) => l.split("=")));
  return { id, x: Number(at.X), y: Number(at.Y), width: Number(at.WIDTH), height: Number(at.HEIGHT) };
}
/** Small programs for macOS, which has no command for this. */
function swift(name) {
  const source = {
    window: `import CoreGraphics
let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in all where (w["kCGWindowOwnerName"] as? String) == "Presence Studio" && (w["kCGWindowLayer"] as? Int) == 0 {
  let b = w["kCGWindowBounds"] as! [String: Double]
  if b["Height"]! > 200 { print(Int(b["X"]!), Int(b["Y"]!), Int(b["Width"]!), Int(b["Height"]!)); break }
}`,
    click: `import CoreGraphics
import Foundation
let p = CGPoint(x: Double(CommandLine.arguments[1])!, y: Double(CommandLine.arguments[2])!)
for t in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
  CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap)
  usleep(120000)
}`,
  }[name];
  const file = join(temp, name);
  if (!existsSync(file)) {
    writeFileSync(`${file}.swift`, source);
    run("swiftc", ["-O", "-o", file, `${file}.swift`]);
  }
  return file;
}
/** Clicks at a place inside the window. */
const click = (at, x, y) => (mac ? run(swift("click"), [at.x + x, at.y + y].map(String)) : run("xdotool", ["mousemove", "--window", at.id, String(x), String(y), "click", "1"]));
async function picture(name) {
  const file = join(out, `${name}.png`);
  try {
    if (windows) await page.screenshot({ path: file });
    else if (mac) run("screencapture", ["-x", file]);
    else run("import", ["-window", "root", file]);
  } catch (e) {
    console.log("     no picture", name, e.message.split("\n")[0]);
  }
}
const opened = async () => (windows ? !!(await attach()) : until(frame, 60_000));

// ---- Packages.
const arch = process.arch;
/** End of the file name of the package for this system. */
const ending = (v, a = arch) => {
  const dot = (s) => new RegExp(`${s.replaceAll(".", "\\.")}$`);
  if (windows) return dot(`_${v}_${a}-setup.exe`);
  if (mac) return dot(`_${v}_${a === "arm64" ? "aarch64" : "x64"}.dmg`);
  return dot({ deb: `_${v}_${a === "arm64" ? "arm64" : "amd64"}.deb`, rpm: `-${v}-1.${a === "arm64" ? "aarch64" : "x86_64"}.rpm`, appimage: `_${v}_${a === "arm64" ? "aarch64" : "amd64"}.AppImage` }[kind]);
};
function install(file) {
  if (windows) return run(file, ["/S"]);
  if (mac) {
    const at = join(temp, "disk");
    run("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", at, file]);
    rmSync("/Applications/Presence Studio.app", { recursive: true, force: true });
    run("cp", ["-R", join(at, "Presence Studio.app"), "/Applications/"]);
    return run("hdiutil", ["detach", at]);
  }
  if (kind === "appimage") return copyFileSync(file, image), chmodSync(image, 0o755);
  return kind === "deb" ? root("apt-get", "install", "-y", file) : root("dnf", "install", "-y", file);
}
/** One file of a release on GitHub, without signing in, compared with the list of checksums there. */
async function download(v, wanted) {
  const list = await fetch(`${releases}/download/v${v}/SHA256SUMS`).then((a) => (a.ok ? a.text() : Promise.reject(new Error(`SHA256SUMS of ${v}: ${a.status}`))));
  const [sum, name] = list.split("\n").map((l) => l.trim().split(/\s+\*?/)).find(([, n]) => n && wanted.test(n)) ?? [];
  if (!name) throw new Error(`${v} has no package for this system: ${wanted}`);
  const bytes = Buffer.from(await fetch(`${releases}/download/v${v}/${name}`).then((a) => a.arrayBuffer()));
  check(createHash("sha256").update(bytes).digest("hex") === sum, "the package of the real release has the published checksum", name);
  const file = join(temp, name);
  writeFileSync(file, bytes);
  return file;
}

const activity = { appId: "", kind: "playing", name: "Atlas", details: "Refactoring the parser", detailsUrl: "", state: "Two tests to go", stateUrl: "", display: "name", large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [{ label: "View repository", url: "https://example.com/" }], timer: { type: "elapsed" }, party: null };
const profile = (name, a = activity) => ({ id: "", name, icon: "custom", color: "teal", category: "Work", favorite: name === "Coding", shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0, activity: a });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function tryPackage() {
  const folder = resolve(first);
  const file = readdirSync(folder).find((f) => ending(version).test(f.replaceAll(" ", ".")));
  if (!file) throw new Error(`no package for this system in ${folder}: ${readdirSync(folder)}`);
  install(join(folder, file));
  check(versions().every((v) => v === version), `${file} installs, and its programs are ${version}`, versions().join());
  if (mac) {
    // Without a whole seal, macOS calls a downloaded app damaged and offers no way to open it.
    let problem = "";
    try {
      run("codesign", ["--verify", "--deep", "--strict", "/Applications/Presence Studio.app"]);
    } catch (e) {
      problem = String(e.stderr);
    }
    check(!problem, "the seal of the app is whole", problem);
  }

  const began = Date.now();
  go(studio);
  check(await opened(), "the window opens", `${((Date.now() - began) / 1000).toFixed(1)} s with everything cold`);
  check(await until(async () => (await load())?.state.version === version), "the engine answers");
  await sleep(4000);
  await picture(`${kind}-1-first-start`);
  if (windows) {
    // The way of somebody who opens it for the first time.
    await page.getByRole("button", { name: /^Coding/ }).first().click();
    await page.getByRole("button", { name: /^Open the studio/ }).click();
    await page.locator("#go-live").click();
    check(await until(() => shown()?.details), "a template, Open the studio, Apply: Discord shows the activity", JSON.stringify(shown()));
    await sleep(1500);
  } else {
    const { settings } = await load();
    await ask("setSettings", { settings: { ...settings, onboarded: true, appId: process.env.PS_APP_ID ?? settings.appId } });
    const { id } = await ask("saveProfile", { profile: profile("Coding") });
    await ask("activate", { id });
    check(await until(() => shown()?.details === activity.details), "Discord shows the activity", JSON.stringify(shown()));
    await sleep(1500);
  }
  await picture(`${kind}-2-live`);
  check(names() === "presence-engine,presence-studio", "one engine and one window run", names());
  await quit();
  check(processes().length === 0, "quitting leaves nothing running", names());
  if (windows) {
    run(join(place, "uninstall.exe"), ["/S"]);
    check(await until(() => !existsSync(studio)), "uninstalling removes the programs");
  } else if (kind === "deb" || kind === "rpm") {
    kind === "deb" ? root("apt-get", "remove", "-y", "presence-studio") : root("dnf", "remove", "-y", "presence-studio");
    check(!existsSync(studio), "uninstalling removes the programs");
  }
}

async function tryUpdate() {
  const old = first;
  // An x64 copy on Windows for ARM is a real case too, because 0.1.0 had no other.
  const a = process.env.PS_ARCH || arch;
  const package_ = await download(old, ending(old, a));
  install(package_);
  check(versions().every((v) => v === old), `${old} is installed`, versions().join());

  // Somebody's profiles, rules and settings, and an activity on Discord. No window yet.
  go(engine, [...engineArgs, "--background"]);
  check(await until(async () => (await load())?.state.version === old), `the engine of ${old} runs in the background`);
  const { settings } = await load();
  await ask("setSettings", { settings: { ...settings, onboarded: true, appId: "123456789012345678", appearance: { ...settings.appearance, theme: "dark" }, startup: { ...settings.startup, restoreLast: true } } });
  const coding = await ask("saveProfile", { profile: profile("Coding") });
  await ask("saveProfile", { profile: profile("Evening", { ...activity, kind: "listening", name: "Music", details: "سهرة هادئة", buttons: [] }) });
  await ask("setRules", { rules: [{ id: "", name: "Night", enabled: true, trigger: null, join: "all", conditions: [{ type: "siteActive", site: "example.com" }], action: { type: "pause" }, delayS: 0, cooldownS: 0 }] });
  await ask("activate", { id: coding.id });
  check(await until(() => shown()?.details === activity.details), "Discord shows the activity");

  // It looks 20 seconds after its start.
  let windowsSeen = 0;
  const began = Date.now();
  const found = await until(async () => {
    if (!windows && frame()) windowsSeen++;
    return (await load())?.state.update?.version === version;
  }, 120_000);
  check(found, `the background engine finds ${version} in the real release by itself`, `${((Date.now() - began) / 1000).toFixed(0)} s`);
  await until(() => names() === "presence-engine", 10_000);
  check(names() === "presence-engine" && !windowsSeen, "without opening the window", names());
  const update = (await load()).state.update;
  check(update.notes?.length > 200, "with its release notes", `${update.notes?.length} letters`);

  const before = await load();
  const live = shown();
  const times = connections();
  go(studio, ["--page", "updates"]);
  check(await opened(), "the window opens");
  await sleep(4000);
  const first_ = processes().map((p) => p.pid);

  if (windows) {
    const text = (t, ms = 40_000) => page.getByText(t).first().waitFor({ timeout: ms }).then(() => true, () => false);
    await page.getByRole("button", { name: "Check for updates", exact: true }).click();
    check(await text("Update available"), "“Check for updates” says that an update is available");
    check(await text(version), `and names ${version}`);
    const notes = await page.locator("main, body").first().innerText();
    const line = readNotes(update.notes);
    check(notes.includes(line), "the release notes are on the page", line);
    await picture("1-found");
    // The download from GitHub can take less than a second, so the page itself writes down what it showed.
    await page.evaluate(() => {
      window.seen = [];
      const look = () => {
        const p = document.querySelector("[role=progressbar], progress");
        const now = p && `${p.getAttribute("value") ?? p.getAttribute("aria-valuenow")} ${document.body.innerText.match(/[\d.]+ of [\d.]+ MB/)?.[0] ?? ""}`;
        if (now && window.seen.at(-1) !== now) window.seen.push(now);
        const t = document.body.innerText.match(/Installing the update[^\n]*/)?.[0];
        if (t && window.seen.at(-1) !== t) window.seen.push(t);
        requestAnimationFrame(look);
      };
      look();
    });
    await page.getByRole("button", { name: "Update now", exact: true }).click();
    let seen = [];
    let shot = false;
    await until(async () => {
      const now = await page.evaluate(() => window.seen).catch(() => null);
      if (now) seen = now;
      if (now?.length && !shot) {
        shot = true;
        await picture("2-downloading");
      }
      return !now;
    }, 120_000);
    check(seen.some((s) => /MB/.test(s) || /^[0-9.]+/.test(s)), "progress is shown inside the app", seen.slice(0, 12).join(" | "));
  } else {
    await picture(`${kind}-1-found`);
    const at = frame();
    if (at.id) run("xdotool", ["windowactivate", "--sync", at.id]);
    // The button "Update now" of 0.1.0, in the middle of its page.
    const [x, y] = (process.env.PS_BUTTON ?? "").split(",").map(Number);
    // The first click into a window behind others only brings it to the front on macOS.
    if (mac) (click(at, 560, 75), await sleep(1500));
    click(at, x || 768, y || 317);
    for (let i = 0; i < 6; i++) {
      await sleep(400);
      await picture(`${kind}-2-downloading-${i}`);
    }
  }

  const done = await until(async () => {
    const s = (await load())?.state;
    return s?.version === version && s.finishedUpdate;
  }, 180_000);
  check(done, `${version} runs by itself after “Update now”`);
  if (!done) return picture("failed");
  check((await load()).state.finishedUpdate.ok, "and knows that the update worked");
  check(await until(() => !processes().some((p) => first_.includes(p.pid)), 20_000), "the old engine and window are gone");
  check(await opened(), "the window came back by itself");
  await sleep(4000);
  await picture(`${kind}-3-after`);
  if (windows) check(await page.getByText(`Updated to ${version}`).first().waitFor({ timeout: 10_000 }).then(() => true, () => false), "it says that it was updated");
  check(versions().every((v) => v === version), `all programs are ${version}`, versions().join());
  if (windows) check(quiet("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Presence Studio", "/v", "DisplayVersion"]).includes(version), "Windows lists the new version");
  if (kind === "deb") check(run("dpkg-query", ["-W", "-f=${Version}", "presence-studio"]) === version, "the system lists the new version");
  if (kind === "rpm") check(run("rpm", ["-q", "--qf", "%{version}", "presence-studio"]) === version, "the system lists the new version");
  const after = await load();
  check(same(before.library, after.library), "profiles, automatic switches and apps are the same", `${after.library.profiles.length} profiles, ${after.library.rules.length} rule`);
  const lost = Object.keys(before.settings).filter((k) => !contains(after.settings[k], before.settings[k]));
  check(!lost.length, "settings are the same", lost.map((k) => `${k}: ${JSON.stringify(before.settings[k])} | ${JSON.stringify(after.settings[k])}`).join("\n"));
  check(await until(() => connections() > times && shown()), "the new engine connects to Discord");
  check(same(shown(), live), "and shows the same activity with the time it had", same(shown(), live) ? "" : `${JSON.stringify(live)} | ${JSON.stringify(shown())}`);
  check(await until(() => !existsSync(join(data, "update")), 30_000), "no downloaded files are left");
  check(names() === "presence-engine,presence-studio", "one engine and one window run", names());
  await quit();
}
/** The first words of the notes that stand on the page as they are. */
const readNotes = (notes) => notes.split("\n").map((l) => l.trim()).find((l) => l && !/^[#*\->[`]/.test(l)).slice(0, 40);
/** A newer version may add settings, but the old ones have to stay. */
const contains = (now, then) => (then && typeof then === "object" && !Array.isArray(then) ? Object.keys(then).every((k) => contains(now?.[k], then[k])) : same(now, then));

try {
  await quit();
  rmSync(data, { recursive: true, force: true });
  await (mode === "install" ? tryPackage() : tryUpdate());
} catch (e) {
  check(false, e.stack.slice(0, 1500), String(e.stderr ?? "").slice(0, 1500));
  if (!windows || page) await picture("failed");
}
console.log(bad ? `${bad} failed` : "all passed", `| ${process.platform} ${arch} ${kind}`, existsSync(out) ? realpathSync(out) : "");
process.exit(bad ? 1 : 0);
