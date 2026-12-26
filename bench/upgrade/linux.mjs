// The upgrade on Linux, for the .deb and the AppImage, in the container of bench/install/linux.Dockerfile
// (for the .rpm, in the one of bench/upgrade/fedora.Dockerfile):
//   docker run --rm --init --network none -v <project>/target/upgrade:/up:ro -v <project>/bench/upgrade:/t:ro
//     -v <folder>:/out ps-linux:tmp node /t/linux.mjs [deb|rpm|appimage|appimage-broken|appimage-mute]
//
// GitHub and Discord are stand-ins. The system asks for a password before it installs a .deb or .rpm; here a
// small script stands in for that dialog and says yes.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";

const [was, next] = [process.env.OLD ?? "0.1.0", process.env.NEW ?? "0.1.1"];
const sh = (c) => execFileSync("sh", ["-c", c], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const quiet = (c) => {
  try {
    return sh(c);
  } catch {
    return "";
  }
};
if (process.getuid() === 0) {
  // The machine: names and certificate of the stand-in, a user, a screen.
  appendFileSync("/etc/hosts", "\n127.0.0.1 github.com release-assets.githubusercontent.com\n");
  const fedora = existsSync("/etc/fedora-release");
  copyFileSync("/up/ca.pem", fedora ? "/etc/pki/ca-trust/source/anchors/upgrade.pem" : "/usr/local/share/ca-certificates/upgrade.crt");
  sh(`${fedora ? "update-ca-trust" : "update-ca-certificates"}; useradd -m tester; mkdir -p /srv/kit /tmp/rt; cp /up/packages/* /up/mock-linux /srv/kit; chmod 755 /srv/kit/mock-linux; chmod -R a+rwX /srv/kit; chown tester /tmp/rt; chmod 700 /tmp/rt; chmod 777 /out`);
  writeFileSync("/usr/local/bin/pkexec", "#!/bin/sh\necho \"$@\" >> /srv/kit/pkexec.txt\nexec /srv/as-root \"$@\"\n");
  // A program with the right of root stands in for the answer to the password dialog.
  writeFileSync("/tmp/r.c", '#include <unistd.h>\nint main(int c,char**v){setgid(0);setuid(0);execvp(v[1],v+1);return 1;}');
  sh("gcc -o /srv/as-root /tmp/r.c; chmod 4755 /srv/as-root; chmod 755 /usr/local/bin/pkexec");
  spawn("node", ["/t/server.mjs", "/srv/kit"], { stdio: "ignore" });
  spawn("Xvfb", [":7", "-screen", "0", "1280x800x24", "-nolisten", "tcp"], { stdio: "ignore" });
  sh(fedora ? `rpm -i /srv/kit/*-${was}-*.rpm` : `dpkg -i /srv/kit/*_${was}_*.deb`);
  const child = spawn("su", ["tester", "-c", `DISPLAY=:7 XDG_RUNTIME_DIR=/tmp/rt WEBKIT_DISABLE_COMPOSITING_MODE=1 PRESENCE_STUDIO_DISCORD=/tmp/rt/discord APPIMAGE_EXTRACT_AND_RUN=1 dbus-run-session -- node /t/linux.mjs ${process.argv.slice(2).join(" ")}`], { stdio: "inherit" });
  child.once("exit", (code) => process.exit(code ?? 1));
} else await test();

async function test() {
  const kit = "/srv/kit";
  const home = "/home/tester";
  const data = join(home, ".local/share/presence-studio");
  process.env.HOME = home;
  process.chdir(home);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (test, ms = 30000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await test()) return true;
    return false;
  };
  let bad = 0;
  const check = (ok, what, detail = "") => {
    console.log(ok ? "ok   " : "FAIL ", what, detail);
    if (!ok) bad++;
  };
  const mode = (m) => writeFileSync(join(kit, "mode.json"), JSON.stringify(m));
  mode({});
  spawn(join(kit, "mock-linux"), ["/tmp/rt/discord"], { stdio: ["ignore", openSync(join(kit, "discord.txt"), "a"), "ignore"] });
  spawn("openbox", { stdio: "ignore" });
  const discord = () => readFileSync(join(kit, "discord.txt"), "utf8").trim().split("\n");
  /** How often the engine connected, and what it said since the last time. */
  const said = () => ({ times: discord().filter((l) => l === "connected").length, now: discord().slice(discord().lastIndexOf("connected")).filter((l) => l.startsWith("{")).at(-1) });
  const lastActivity = () => JSON.parse(discord().filter((l) => l.startsWith("{")).at(-1) ?? "null");

  /** Ask the engine one thing, like the interface does. */
  const ask = (method, params) =>
    new Promise((yes, no) => {
      const s = createConnection(readFileSync(join(data, "endpoint"), "utf8").trim());
      let rest = "";
      s.setTimeout(4000, () => s.destroy(new Error("no answer")));
      s.on("error", no).on("data", (d) => {
        rest += d;
        for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) {
          const v = JSON.parse(rest.slice(0, i));
          if (v.id === 1) (s.destroy(), v.err ? no(new Error(JSON.stringify(v.err))) : yes(v.ok));
        }
      });
      s.write(`${JSON.stringify({ protocol: 1, role: "helper", name: "Test" })}\n${JSON.stringify({ id: 1, method, params })}\n`);
    });
  const requests = () => quiet(`cat ${kit}/requests.txt`);
  const load = () => ask("load").catch(() => null);
  const processes = () =>
    readdirSync("/proc").filter((p) => /^\d+$/.test(p)).flatMap((pid) => {
      try {
        const exe = readlinkSync(`/proc/${pid}/exe`);
        return /presence-(engine|studio)/.test(exe) ? [{ pid, name: /(presence-(engine|studio))( \(deleted\))?$/.exec(exe)?.[1] ?? exe, exe }] : [];
      } catch {
        return [];
      }
    });
  const names = () => processes().map((p) => p.name).sort().join();
  const window = () => quiet("xdotool search --onlyvisible --name '^Presence Studio$'").split("\n")[0];
  const shot = (name) => quiet(`import -window root /out/${name}.png`);

  /** One package: `run` starts the interface, `engine` the engine. */
  const wanted = process.argv.slice(2);
  async function upgrade(kind, { old, file: offered, run, engine, ends, untouched }) {
    if (wanted.length && !wanted.includes(kind)) return;
    console.log(`\n== ${kind}`);
    rmSync(data, { recursive: true, force: true });
    mode({ stable: offered, speed: 20_000_000, claim: next });
    spawn(engine[0], [...engine.slice(1), "--background"], { stdio: "ignore", detached: true }).unref();
    check(await until(async () => (await load())?.state.version === old), `the engine of ${old} runs`);
    const { settings } = await load();
    await ask("setSettings", { settings: { ...settings, onboarded: true, appId: "123456789012345678", startup: { ...settings.startup, restoreLast: false } } });
    const activity = { appId: "", kind: "playing", name: "", details: "Keeps", detailsUrl: "", state: "", stateUrl: "", display: "name", large: { src: "", text: "", url: "" }, small: { src: "", text: "", url: "" }, buttons: [], timer: { type: "elapsed" }, party: null };
    const p = await ask("saveProfile", { profile: { id: "", name: "Kept", icon: "custom", color: "teal", category: "", favorite: false, shortcut: "", subject: "", createdMs: 0, updatedMs: 0, usedMs: 0, activity } });
    await ask("setRules", { rules: [{ id: "", name: "Night", enabled: true, trigger: null, join: "all", conditions: [{ type: "siteActive", site: "example.com" }], action: { type: "pause" }, delayS: 0, cooldownS: 0 }] });
    await ask("activate", { id: p.id });
    check(await until(() => lastActivity()?.details === "Keeps"), "Discord shows the first activity");
    const before = await load();
    const shown = lastActivity();
    const { times } = said();

    execFileSync(run[0], [...run.slice(1), "--check-updates"], { stdio: "ignore" });
    check((await load()).state.update?.version === next, "the check without a window finds the new version");
    check(!window() && names() === "presence-engine", "and leaves only the engine", names());
    spawn(run[0], [...run.slice(1), "--page", "updates"], { stdio: "ignore", detached: true }).unref();
    await until(window);
    await sleep(4000);
    shot(`${kind}-1`);
    const first = processes().map((x) => x.pid);
    // The button "Update now".
    sh(`xdotool windowactivate --sync ${window()} mousemove 868 376 click 1`);
    await sleep(700);
    shot(`${kind}-2`);
    if (untouched) {
      // It is refused before it takes the place of the old one, so nothing ever stops.
      check(await until(() => /broken\.AppImage/.test(requests())) && (await until(() => !existsSync(join(data, "update")))), "the package was downloaded and given up");
      await sleep(3000);
      shot(`${kind}-3`);
      const now = await load();
      check(now?.state.version === old && !now.state.finishedUpdate && first.every((pid) => processes().some((x) => x.pid === pid)), "the old engine and window simply go on", names());
      check(said().times === times && now.state.profile === p.id && readFileSync(image).equals(untouched), "the activity was never interrupted and the file is the same");
      execFileSync(engine[0], [...engine.slice(1), "--quit"], { stdio: "ignore" });
      return check(await until(() => processes().length === 0), "and all of it quits", names());
    }
    const want = ends ?? next;
    check(await until(async () => { const s = (await load())?.state; return s?.version === want && s.finishedUpdate?.version === next; }, 90000), `the engine is ${want} and knows how the update went`);
    if (!ends) check(await until(() => window() && !processes().some((x) => first.includes(x.pid))), "the old engine and window are gone, and a new window is open");
    await sleep(3500);
    shot(`${kind}-3`);
    const after = await load();
    if (!after) return check(false, "no engine answers");
    check(after.state.finishedUpdate.ok === !ends, ends ? "it says that the old version is back" : "it says that it worked");
    check(sh(`${run.join(" ")} --version`) === want && sh(`${engine.join(" ")} --version`) === want, `the programs are ${want}`);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    check(same(before.library, after.library) && same(before.settings, after.settings), "profiles, automations and settings are the same");
    check(after.state.profile === p.id && said().times > times && same(JSON.parse(said().now ?? "null"), shown), "the same activity is shown with the time it had");
    check(names() === "presence-engine,presence-studio", "one engine and one window run", names());
    check(!existsSync(join(data, "update")), "nothing is left in the update folder");
    check(!quiet("pgrep -f '[s]leep 600'"), "nor an engine that hangs");
    execFileSync(engine[0], [...engine.slice(1), "--quit"], { stdio: "ignore" });
    check(await until(() => processes().length === 0), "and all of it quits", names());
  }

  const file = (end) => readdirSync(kit).find((f) => new RegExp(`[_-]${next.replaceAll(".", "\\.")}[_-]`).test(f) && f.endsWith(end));
  const image = join(home, "app.AppImage");
  const putImage = () => {
    cpSync(join(kit, readdirSync(kit).find((f) => f.includes(`_${was}_`) && f.endsWith(".AppImage"))), image);
    chmodSync(image, 0o755);
  };
  mkdirSync(home, { recursive: true });
  try {
    await upgrade("deb", { old: was, file: file(".deb"), run: ["presence-studio"], engine: ["presence-engine"] });
    await upgrade("rpm", { old: was, file: file(".rpm"), run: ["presence-studio"], engine: ["presence-engine"] });
    if (existsSync("/etc/fedora-release")) check(sh("rpm -q --qf '%{version}' presence-studio") === next, "the system lists the new version");
    console.log("     asked for the password for:", quiet(`cat ${kit}/pkexec.txt`));
    putImage();
    await upgrade("appimage", { old: was, file: file(".AppImage"), run: [image], engine: [image, "--engine"] });
    putImage();
    await upgrade("appimage-broken", { old: was, file: "broken.AppImage", run: [image], engine: [image, "--engine"], untouched: readFileSync(image) });
    putImage();
    await upgrade("appimage-mute", { old: was, file: "mute.AppImage", run: [image], engine: [image, "--engine"], ends: was });
  } catch (e) {
    check(false, e.message.slice(0, 1000));
    shot("failed");
  }
  console.log(bad ? `${bad} failed` : "all passed");
  process.exit(bad ? 1 : 0);
}
