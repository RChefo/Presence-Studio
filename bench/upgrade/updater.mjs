// The updater on its own, with a stand-in for the installer that copies programs: node bench/upgrade/updater.mjs
//
// Runs in a data folder and a program folder of its own, so the installed copy, the registry and the
// startup entry stay as they are. Windows only. The real installer is used in the virtual machine.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const out = join(root, "target/upgrade/local");
const src = join(out, "src");
const programs = ["presence-engine.exe", "presence-bridge.exe", "presence-studio.exe"];
rmSync(out, { recursive: true, force: true });
mkdirSync(src, { recursive: true });

// Two versions of the same source.
for (const name of ["Cargo.toml", "Cargo.lock", "crates", "LICENSE-MIT", "THIRD_PARTY_LICENSES.txt"]) cpSync(join(root, name), join(src, name), { recursive: true });
for (const name of ["src-tauri", "dist"]) cpSync(join(root, "app", name), join(src, "app", name), { recursive: true, filter: (f) => !/[\\/](gen|binaries)$/.test(f) });
const manifest = join(src, "Cargo.toml");
for (const version of ["0.1.1", "0.1.0"]) {
  writeFileSync(manifest, readFileSync(manifest, "utf8").replace(/^version = ".*"/m, `version = "${version}"`));
  execFileSync("cargo", ["update", "-q", "--workspace", "--offline"], { cwd: src, stdio: "inherit" });
  // The programs of both versions share a file name, and cargo does not notice the change.
  const known = join(root, "target/upgrade/debug/debug/.fingerprint");
  if (existsSync(known)) for (const name of readdirSync(known).filter((n) => n.startsWith("presence-"))) rmSync(join(known, name), { recursive: true });
  execFileSync("cargo", ["build", "-q", "-p", "presence-engine", "-p", "presence-bridge", "-p", "presence-studio", "--features", "tauri/custom-protocol"], { cwd: src, stdio: "inherit", env: { ...process.env, CARGO_TARGET_DIR: join(root, "target/upgrade/debug") } });
  mkdirSync(join(out, version));
  for (const p of programs) cpSync(join(root, "target/upgrade/debug/debug", p), join(out, version, p));
}
// Copies the programs of a folder over the installed ones, slowly. It can also fail half-way.
writeFileSync(join(out, "setup.rs"), `
use std::{env::var, fs, path::Path, thread::sleep, time::Duration};
fn main() {
    let (from, to, how) = (var("PS_NEW").unwrap(), var("PS_APP").unwrap(), var("PS_HOW").unwrap());
    for p in ["presence-bridge.exe", "presence-engine.exe", "presence-studio.exe"] {
        if fs::copy(Path::new(&from).join(p), Path::new(&to).join(p)).is_err() { std::process::exit(2) }
        if how == "slow" { fs::write(Path::new(&to).join("half"), p).unwrap(); }
        sleep(Duration::from_millis(if how == "slow" { 5000 } else { 100 }));
        if how == "fail" { std::process::exit(1) }
    }
}`);
writeFileSync(join(out, "mute.rs"), `fn main() { match std::env::args().nth(1).as_deref() { Some("--version") => println!("0.1.1"), Some("--quit") => {}, _ => std::thread::sleep(std::time::Duration::from_secs(120)) } }`);
for (const name of ["setup", "mute"]) execFileSync("rustc", ["-O", "-o", join(out, `${name}.exe`), join(out, `${name}.rs`)]);
cpSync(join(out, "0.1.1"), join(out, "mute"), { recursive: true });
cpSync(join(out, "mute.exe"), join(out, "mute/presence-engine.exe"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await test()) return true;
  return false;
};
let bad = 0;
/** One case, in folders of its own so that all can run at the same time. */
async function scenario(name, { from = "0.1.1", how = "", expect, during, half }) {
  const app = join(out, name, "app");
  const data = join(out, name, "data");
  const check = (ok, what, detail = "") => {
    console.log(ok ? "ok   " : "FAIL ", `${name}: ${what}`, detail);
    if (!ok) bad++;
  };
  cpSync(join(out, "0.1.0"), app, { recursive: true });
  mkdirSync(join(data, "update"), { recursive: true });
  const env = { ...process.env, PRESENCE_STUDIO_DIR: data, PRESENCE_STUDIO_DISCORD: "none", PS_NEW: join(out, from), PS_APP: app, PS_HOW: how };
  const engine = join(app, programs[0]);
  const updater = join(data, "update/presence-updater.exe");
  const processes = () => JSON.parse(execFileSync("powershell", ["-NoProfile", "-Command", `ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${join(out, name)}\\*' } | Select-Object Name, ProcessId)`], { encoding: "utf8" }) || "[]");
  const versions = () => programs.map((p) => execFileSync(join(app, p), ["--version"], { env, encoding: "utf8" }).trim()).join();

  let oldEnded = true;
  if (!half) {
    const old = spawn(engine, ["--background"], { env, stdio: "ignore" });
    oldEnded = new Promise((r) => old.once("exit", r));
    await until(() => existsSync(join(data, "endpoint")));
  }
  cpSync(engine, updater);
  cpSync(join(out, "setup.exe"), join(data, "update/setup.exe"));
  writeFileSync(join(data, "update/plan.json"), JSON.stringify({ from: "0.1.0", to: "0.1.1", folder: app, tries: half?.tries ?? 0, starts: 0, saved: !!half, started: false }));
  if (half) {
    // As it is after an interruption: the copies are complete, the programs are not.
    cpSync(app, join(data, "update/old"), { recursive: true });
    mkdirSync(join(data, "update/user"));
    writeFileSync(join(app, programs[2]), "torn");
  }
  const started = Date.now();
  let work = half?.start ? undefined : spawn(updater, ["--install-update"], { env, stdio: "ignore" });
  if (half?.start) await half.start({ env, app, updater, check });
  if (during) work = (await during({ work, env, app, data, engine, processes, check })) ?? work;
  check(await until(() => !existsSync(join(data, "update/plan.json")), 120000), "it comes to an end", `${((Date.now() - started) / 1000).toFixed(1)} s`);
  check((await Promise.race([oldEnded, sleep(100)])) !== undefined, "the old engine ended by itself");
  const now = versions();
  check(now === Array(3).fill(expect).join(), `all programs are ${expect}`, now);
  await until(() => processes().length === 1);
  const left = processes();
  check(left.length === 1 && left[0].Name === programs[0], "exactly one engine runs and nothing else", left.map((p) => p.Name).join());
  await sleep(11000);
  check(!existsSync(join(data, "update")), "the update folder is gone afterwards", existsSync(join(data, "update")) ? readdirSync(join(data, "update")).join() : "");
  execFileSync(engine, ["--quit"], { env });
  check(await until(() => processes().length === 0), "and it quits");
}

const engineHandsOver = async ({ env, app, check }) => {
  const engine = spawn(join(app, programs[0]), ["--background"], { env, stdio: "ignore" });
  check((await new Promise((r) => engine.once("exit", r))) === 0, "an engine that is started hands over and ends");
};
const kill = (id) => {
  try {
    process.kill(id);
  } catch {
    // It ended by itself in the meantime.
  }
};
await Promise.all([
  scenario("normal", { expect: "0.1.1" }),
  scenario("fails", { how: "fail", expect: "0.1.0" }),
  scenario("mute", { from: "mute", expect: "0.1.0" }),
  scenario("interrupted", {
    how: "slow", expect: "0.1.1",
    // Everything is cut off while the programs are half replaced. Then the user opens the app.
    async during({ work, env, app, processes, check }) {
      await until(() => existsSync(join(app, "half")));
      kill(work.pid);
      for (const p of processes()) kill(p.ProcessId);
      await until(() => processes().length === 0);
      env.PS_HOW = "";
      const engine = spawn(join(app, programs[0]), ["--background"], { env, stdio: "ignore" });
      check((await new Promise((r) => engine.once("exit", r))) === 0, "an engine started in between hands over and ends");
    },
  }),
  // Three interruptions, and a browser holds the bridge while the old version is put back.
  scenario("held", {
    expect: "0.1.0",
    half: {
      tries: 3,
      async start({ env, app, updater }) {
        cpSync(join(out, "mute.exe"), join(app, programs[1]));
        const bridge = spawn(join(app, programs[1]), ["wait"], { stdio: "ignore" });
        await sleep(300);
        spawn(updater, ["--install-update"], { env, stdio: "ignore" });
        setTimeout(() => bridge.kill(), 9000);
      },
    },
  }),
  // The file of the updater was damaged or is blocked.
  scenario("blocked", {
    expect: "0.1.1",
    half: { tries: 1, async start(all) { writeFileSync(all.updater, "no program"); await engineHandsOver(all); } },
  }),
  scenario("early", {
    how: "slow", expect: "0.1.1",
    async during({ env, app, processes, check }) {
      await until(() => existsSync(join(app, "half")));
      const engine = spawn(join(app, programs[0]), ["--background"], { env, stdio: "ignore" });
      check((await new Promise((r) => engine.once("exit", r))) === 0, "a program started meanwhile ends at once");
    },
  }),
]);
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
