// The upgrade test itself. Runs inside the test machine as the signed-in user, started by run.mjs:
//   node windows.mjs <phase> [old version] [new version] [version of the beta channel]
//
// It installs the old package, uses the app the way a person does, lets it update itself from the
// stand-in for GitHub, and looks at what is there afterwards.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, createConnection } from "node:net";
import { join } from "node:path";
import { chromium } from "./playwright-core/index.mjs";

const [phase, was = "0.1.0", next = "0.1.1", early = "0.2.0-beta.1"] = process.argv.slice(2);
const here = import.meta.dirname;
const packages = join(here, "packages");
const local = process.env.LOCALAPPDATA;
const app = join(local, "Presence Studio");
const data = join(local, "io.github.rchefo.presence-studio");
const engine = join(app, "presence-engine.exe");
const studio = join(app, "presence-studio.exe");
const setup = (version) => `Presence Studio_${version}_x64-setup.exe`;
const [OLD, NEW, BETA] = [was, next, early].map(setup);
const RUN = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";

let bad = 0;
const check = (ok, what, detail = "") => {
  console.log(ok ? "ok   " : "FAIL ", what, detail);
  if (!ok) bad++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await test()) return true;
  return false;
};
const mode = (m) => writeFileSync(join(packages, "mode.json"), JSON.stringify(m));
const requests = () => (existsSync(join(packages, "requests.txt")) ? readFileSync(join(packages, "requests.txt"), "utf8") : "");
const ps = (script) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim();
const processes = () => JSON.parse(ps(`ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${app}\\*' -or $_.ExecutablePath -like '${data}\\update\\*' } | Select-Object Name, ProcessId, CommandLine)`) || "[]");
const names = () => processes().map((p) => p.Name).sort().join();
const reg = (...args) => {
  try {
    return execFileSync("reg", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};
const PROGRAMS = ["presence-engine.exe", "presence-bridge.exe", "presence-studio.exe"];
const version = () => PROGRAMS.map((p) => execFileSync(join(app, p), ["--version"], { encoding: "utf8" }).trim());
const listed = () => /DisplayVersion\s+REG_SZ\s+(\S+)/.exec(reg("query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Presence Studio", "/v", "DisplayVersion"))?.[1];
const read = (name) => JSON.parse(readFileSync(join(data, name), "utf8"));

// A stand-in for Discord, which writes down what it is told.
const discordLog = join(here, "discord.txt");
const discord = () => (existsSync(discordLog) ? readFileSync(discordLog, "utf8") : "");

async function attach() {
  let browser;
  await until(async () => (browser = await chromium.connectOverCDP("http://127.0.0.1:9222").catch(() => undefined)), 30000);
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(10000);
  return page;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const text = (page, t, ms = 15000) => page.getByText(t).first().waitFor({ timeout: ms }).then(() => true, () => false);
const start = (args = []) => spawn(studio, args, { detached: true, stdio: "ignore" }).unref();
const quit = async () => {
  if (existsSync(engine)) execFileSync(engine, ["--quit"]);
  await until(() => processes().length === 0);
};
const install = (file) => execFileSync(join(packages, file), ["/S"]);

/** Ask the engine one thing, like the interface does. */
const ask = (method, params) =>
  new Promise((yes, no) => {
    const s = createConnection(readFileSync(join(data, "endpoint"), "utf8").trim());
    let rest = "";
    s.on("error", no).on("data", (d) => {
      rest += d;
      for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) {
        const v = JSON.parse(rest.slice(0, i));
        if (v.id === 1) (s.destroy(), v.err ? no(new Error(JSON.stringify(v.err))) : yes(v.ok));
      }
    });
    s.write(`${JSON.stringify({ protocol: 1, role: "helper", name: "Test" })}\n${JSON.stringify({ id: 1, method, params })}\n`);
  });

async function fresh() {
  await quit();
  if (existsSync(join(app, "uninstall.exe"))) {
    execFileSync(join(app, "uninstall.exe"), ["/S"]);
    await until(() => !existsSync(engine), 30000);
    await sleep(1500);
  }
  rmSync(data, { recursive: true, force: true });
  install(OLD);
}

/** The first start, with things that must survive: profiles, a rule, settings, the startup entry and a live profile. */
async function setUp() {
  start();
  const page = await attach();
  await button(page, "Start").click();
  await page.getByLabel("Application ID").fill("123456789012345678");
  await button(page, "Next").click();
  await button(page, "Coding").click();
  await button(page, "Next").click();
  await page.getByRole("button", { name: /Open the studio|Finish|Done/ }).click();
  await page.getByRole("region", { name: "Draft", exact: true }).waitFor();
  await page.keyboard.press("Control+Enter");
  check(await until(() => discord().includes("\n{"), 30000), "Discord shows the first activity");
  await page.locator("header").getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("switch", { name: /Start with|Start when|sign in/i }).first().click();
  await until(() => reg("query", RUN).includes("Presence Studio"));
  await ask("setRules", { rules: [{ id: "", name: "Night", enabled: true, trigger: null, join: "all", conditions: [{ type: "siteActive", site: "example.com" }], action: { type: "pause" }, delayS: 0, cooldownS: 0 }] });
  check(await until(() => existsSync(join(data, "library.json")) && read("library.json").rules?.length === 1 && read("library.json").profiles?.length > 0), "a profile, an automation, settings and a startup entry are there");
  return page;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Without what the engine writes by itself. */
const kept = () => ({ library: read("library.json"), settings: read("settings.json"), run: reg("query", RUN) });
const difference = (a, b) => Object.keys(a).filter((k) => !same(a[k], b[k])).map((k) => `${k}: ${JSON.stringify(a[k]).slice(0, 300)} | ${JSON.stringify(b[k]).slice(0, 300)}`).join("\n");
/** What Discord was told since the engine connected last, and how often it connected. */
const shown = () => {
  const lines = discord().split("\n").map((l) => l.trim());
  const at = lines.lastIndexOf("connected");
  return { times: lines.filter((l) => l === "connected").length, now: at < 0 ? undefined : lines.slice(at).filter((l) => l.startsWith("{")).at(-1) };
};
const lastActivity = () => JSON.parse(discord().trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null");

async function expectVersion(want, before, activity, times = 0) {
  check(same(version(), Array(3).fill(want)), `all programs are ${want}`, version().join());
  check(listed() === want, "Windows lists that version", listed());
  if (before) check(same(kept(), before), "profiles, automations, settings and the startup entry are the same", difference(before, kept()));
  if (activity !== undefined) {
    const again = await until(() => shown().times > times && shown().now, 30000);
    const now = JSON.parse(shown().now ?? "null");
    check(again && same(now, activity), "the new engine shows the same activity with the time it had", same(now, activity) ? "" : `${JSON.stringify(activity)} | ${JSON.stringify(now)}`);
  }
  check(processes().filter((p) => p.Name === "presence-engine.exe").length === 1, "exactly one engine", names());
}
const gone = (ids) => until(() => !processes().some((p) => ids.includes(p.ProcessId)));

const phases = {
  /** By hand from the window, including all that can go wrong before anything is replaced. */
  async window() {
    mode({});
    await fresh();
    check(same(version(), Array(3).fill(was)), "the old package installs on a clean Windows");
    const page = await setUp();
    const nav = page.getByRole("button", { name: "Updates", exact: true });
    await nav.click();
    const look = () => button(page, "Check for updates").click();
    await look();
    check(await text(page, "You’re up to date."), "nothing newer");
    mode({ fault: "down" });
    await look();
    check(await text(page, /Couldn’t check for updates/), "GitHub does not answer");
    mode({ stable: NEW });
    await look();
    check(await text(page, "Update available"), "a newer version is found");
    check(await text(page, "Automatic updates"), "with its changelog");
    const failed = async (m, what) => {
      mode({ stable: NEW, ...m });
      await page.getByRole("button", { name: /^(Update now|Try again)$/ }).first().click();
      check(await text(page, "The update failed. Nothing changed."), what);
      check(same(version(), Array(3).fill(was)) && names().includes("presence-engine.exe"), "and everything is as before");
    };
    await failed({ fault: "changed" }, "a package that was changed is refused");
    await failed({ stable: OLD, claim: next }, "an old version under a new number is refused");

    // Cancel in the middle, then for real with a connection that breaks on the way.
    mode({ stable: NEW, speed: 400_000 });
    await page.getByRole("button", { name: /^(Update now|Try again)$/ }).first().click();
    check(await text(page, /^[1-9]\d?%$/), "progress is shown", await page.getByRole("progressbar").getAttribute("value"));
    await button(page, "Cancel").click();
    check(await page.getByRole("button", { name: "Update now", exact: true }).waitFor().then(() => true, () => false), "a download can be cancelled");

    const before = kept();
    const activity = lastActivity();
    const { times } = shown();
    const old = processes().map((p) => p.ProcessId);
    writeFileSync(join(packages, "requests.txt"), "");
    mode({ stable: NEW, speed: 2_000_000, fault: "cut" });
    await button(page, "Update now").click();
    const began = Date.now();
    check(await until(() => existsSync(join(data, "update/plan.json")), 60000), "downloaded, although the connection broke on the way");
    check(/fault cut/.test(requests()) && /range=bytes=\d+-/.test(requests()), "and only the rest was asked for again");
    check(await until(() => !existsSync(join(data, "update/plan.json")), 120000), "installed without a question", `${((Date.now() - began) / 1000).toFixed(1)} s with the download`);
    check(await gone(old), "the old engine and window are gone");
    const again = await attach();
    check(await text(again, `Updated to ${next}`), "the window came back by itself and says so");
    await expectVersion(next, before, activity, times);
    await until(() => !existsSync(join(data, "update")), 30000);
    check(names() === "presence-engine.exe,presence-studio.exe", "one engine, one window and no updater are left", names());
    check(!existsSync(join(data, "update")), "the downloaded files are gone");
    await again.screenshot({ path: join(here, "after.png") });
  },

  /** Found in the background without a window, on the beta channel, then installed. */
  async background() {
    writeFileSync(join(packages, "requests.txt"), "");
    mode({ beta: BETA });
    await quit();
    const settings = read("settings.json");
    settings.updates.channel = "beta";
    writeFileSync(join(data, "settings.json"), JSON.stringify(settings));
    const before = kept();
    const began = Date.now();
    spawn(engine, ["--background"], { detached: true, stdio: "ignore" }).unref();
    let window = 0;
    check(await until(() => ((window ||= processes().filter((p) => p.Name === "presence-studio.exe").length), /beta\.json/.test(requests())), 60000), "the engine looks for updates by itself after its start", `${((Date.now() - began) / 1000).toFixed(1)} s`);
    await sleep(3000);
    check(names() === "presence-engine.exe", "and only the engine goes on", names());
    await phases.cost();
    start(["--page", "updates"]);
    const page = await attach();
    check(await text(page, early), "the window knows the version that was found without it");
    await until(() => /\{[^\n]*\n?$/.test(discord()));
    const activity = lastActivity();
    const { times } = shown();
    const old = processes().map((p) => p.ProcessId);
    await button(page, "Update now").click();
    check(await until(() => existsSync(join(data, "update/plan.json")), 60000), "downloaded");
    check(await until(() => !existsSync(join(data, "update/plan.json")), 120000), "and installed");
    check(await gone(old), "the old programs are gone");
    await expectVersion(early, before, activity, times);
    await quit();
  },

  /** What one look for updates costs, and what the engine uses while it waits for the next one. */
  async cost() {
    const one = () => JSON.parse(ps(`$p = New-Object Diagnostics.Process; $p.StartInfo.FileName = '${studio}'; $p.StartInfo.Arguments = '--check-updates'; $p.StartInfo.UseShellExecute = $false; $w = [Diagnostics.Stopwatch]::StartNew(); [void]$p.Start(); $peak = 0; while (-not $p.WaitForExit(2)) { $p.Refresh(); try { $peak = [Math]::Max($peak, $p.PeakWorkingSet64) } catch {} }; ConvertTo-Json @{ ms = $w.ElapsedMilliseconds; cpu = $p.TotalProcessorTime.TotalMilliseconds; peakMB = [Math]::Round($peak / 1MB, 1) }`));
    const all = Array.from({ length: 10 }, one);
    const mid = (k) => all.map((r) => r[k]).sort((a, b) => a - b)[5];
    console.log(`     one look (median of 10): ${mid("ms")} ms, ${mid("cpu")} ms of CPU, ${mid("peakMB")} MB at most`);
    check(requests().split("beta.json").length - 1 >= 22, "each of them asked the server", `${requests().split("beta.json").length - 1} requests`);
    check(names() === "presence-engine.exe", "nothing but the engine is left afterwards", names());
  },

  /** The real GitHub, while the repository is private: nobody gets an update, and nothing breaks. */
  async private() {
    await fresh();
    const page = await setUp();
    const activity = lastActivity();
    await page.getByRole("button", { name: "Updates", exact: true }).click();
    const answer = await fetch("https://github.com/RChefo/Presence-Studio/releases/download/updates/stable.json").then((a) => a.status);
    check(answer === 404, "GitHub keeps the update file from strangers", String(answer));
    await button(page, "Check for updates").click();
    check(await text(page, /Couldn’t check for updates/, 40000), "a check by hand says that it did not work");
    await page.screenshot({ path: join(here, "private.png") });
    check(same(lastActivity(), activity) && names() === "presence-engine.exe,presence-studio.exe", "and the activity goes on", names());
    await quit();
    // The program that looks lives for less than a tenth of a second.
    const watch = spawn("powershell", ["-NoProfile", "-Command", "'ready'; $end = (Get-Date).AddSeconds(60); while ((Get-Date) -lt $end) { $p = [Diagnostics.Process]::GetProcessesByName('presence-studio'); if ($p.Count) { 'seen'; break }; [Threading.Thread]::Sleep(5) }"]);
    let seen = "";
    watch.stdout.on("data", (d) => (seen += d));
    await until(() => seen.includes("ready"), 20000);
    spawn(engine, ["--background"], { detached: true, stdio: "ignore" }).unref();
    check(await until(() => seen.includes("seen"), 60000), "the engine looks by itself after its start");
    check(await until(() => names() === "presence-engine.exe", 40000), "only the engine goes on", names());
    const { state } = await ask("load");
    check(!state.update, "and nothing is said to be new");
    // It was ended completely and started again, so the profile counts from now on.
    const plain = ({ timestamps, ...rest }) => rest;
    const now = JSON.parse(shown().now ?? "null");
    check(now && same(plain(now), plain(activity)) && now.timestamps.start > activity.timestamps.start, "and the same profile is shown", `${JSON.stringify(activity)} | ${discord().trim().split("\n").slice(-4).join(" ")}`);
    await quit();
  },

  /** A new version whose engine never answers. */
  async mute() {
    mode({ stable: "mute_x64-setup.exe", claim: next });
    await fresh();
    const page = await setUp();
    await page.getByRole("button", { name: "Updates", exact: true }).click();
    await button(page, "Check for updates").click();
    const before = kept();
    const activity = lastActivity();
    const { times } = shown();
    await button(page, "Update now").click();
    check(await until(() => existsSync(join(data, "update/plan.json")), 60000), "the package was downloaded");
    check(await until(() => !existsSync(join(data, "update/plan.json")), 180000), "the updater comes to an end");
    const again = await attach();
    check(await text(again, `Couldn’t install ${next}`), "the window says that the old version is back");
    await expectVersion(was, before, activity, times);
  },

  /** Up to the moment in which the host cuts the power. */
  async "power-before"() {
    mode({ stable: NEW });
    await fresh();
    const page = await setUp();
    await page.getByRole("button", { name: "Updates", exact: true }).click();
    await button(page, "Check for updates").click();
    // With it something would start at sign-in anyway.
    await ask("setStartup", { on: false });
    writeFileSync(join(here, "before.json"), JSON.stringify({ kept: kept(), activity: lastActivity() }));
    const state = () => {
      try {
        return PROGRAMS.map((p) => statSync(join(app, p))).map((s) => `${s.size} ${s.mtimeMs}`);
      } catch {
        return [];
      }
    };
    const old = state();
    await button(page, "Update now").click();
    // One program is new and another one still old: the installer is in the middle of its work.
    const end = Date.now() + 60000;
    let now;
    while ((now = state()).every((s, i) => s === old[i]) && Date.now() < end) await sleep(2);
    connect(7777, "host.lan").on("error", (e) => check(false, e.message)).end(PROGRAMS.map((p, i) => `${p} ${now[i] === old[i] ? "old" : "new"}`).join(", "));
    await sleep(5000);
  },
  /** After switching on again and signing in. */
  async "power-after"() {
    const { kept: before, activity } = JSON.parse(readFileSync(join(here, "before.json"), "utf8"));
    console.log("     after switching on:", existsSync(join(data, "update/plan.json")) ? readFileSync(join(data, "update/plan.json"), "utf8") : "no plan", names());
    check(await until(() => !existsSync(join(data, "update/plan.json")), 180000), "the update came to an end by itself after signing in");
    await until(() => existsSync(join(data, "endpoint")), 30000);
    await expectVersion(next, before, activity);
    check(!reg("query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce").includes("Presence Studio"), "nothing is left to run at the next sign-in");
  },
};
try {
  await phases[phase]();
} catch (e) {
  check(false, e.message.slice(0, 1500));
  await attach().then((p) => p.screenshot({ path: join(here, `failed-${phase}.png`) }), () => {});
}
console.log(bad ? `${bad} failed` : "all passed", names(), existsSync(join(data, "update")) ? readdirSync(join(data, "update")).join() : "");
process.exit(bad ? 1 : 0);
