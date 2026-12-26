// Packages for the upgrade test: node bench/upgrade/build.mjs [version…]
//
// Builds installers of several versions from a copy of the source, in which only the version number
// differs, plus one that installs fine and then does not work. They carry the real address of the
// feed on GitHub and a key that is made here and thrown away. Everything stays in target/upgrade.
//
// With PRESENCE_STUDIO_UPDATE_KEY they trust that public key instead, like the packages of a release.
// They are not signed then: the private half does not belong into a build. Sign them afterwards.
import { execFileSync, execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const out = join(root, "target/upgrade");
const src = join(out, "src");
const packages = join(out, "packages");
const windows = process.platform === "win32";
const run = (program, args, cwd, env = {}) => execFileSync(program, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
const tauri = (...args) => run(process.execPath, [join(root, "app/node_modules/@tauri-apps/cli/tauri.js"), ...args], join(root, "app"));

mkdirSync(packages, { recursive: true });
const key = join(out, "throwaway.key");
const real = process.env.PRESENCE_STUDIO_UPDATE_KEY;
if (!real && !existsSync(key)) tauri("signer", "generate", "--ci", "-w", key, "-p", "test");
const env = real ? {} : {
  TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, "utf8").trim(),
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "test",
  PRESENCE_STUDIO_UPDATE_KEY: readFileSync(`${key}.pub`, "utf8").trim(),
};

/** The source as it is, without anything that is built from it. */
function copySource() {
  mkdirSync(src, { recursive: true });
  const skip = new Set(["target", "node_modules", "dist", "gen", "binaries", "test-results", "__pycache__"]);
  const top = new Set(["prototypes", "art", "bench"]);
  for (const name of readdirSync(src)) if (name !== "target") rmSync(join(src, name), { recursive: true, force: true });
  const wanted = (from) => !skip.has(basename(from));
  for (const name of readdirSync(root).filter((n) => wanted(n) && !top.has(n))) cpSync(join(root, name), join(src, name), { recursive: true, filter: wanted });
  // Packages of its own, from pnpm's store. Links to the ones of the project would let pnpm change those.
  execSync("pnpm install --frozen-lockfile --prefer-offline", { cwd: src, stdio: "inherit", env: { ...process.env, CI: "1" } });
}
function setVersion(version) {
  for (const [file, find] of [["Cargo.toml", /^version = ".*"/m], ["app/package.json", /"version": ".*"/]]) {
    const path = join(src, file);
    const text = readFileSync(path, "utf8");
    writeFileSync(path, text.replace(find, (m) => m.replace(/"[^"]*"$/, `"${version}"`)));
  }
  // The lock file names the version of each of our own packages.
  run("cargo", ["update", "--workspace", "--offline"], src);
}
if (windows) {
  // The stand-in for Discord. A clean Windows lacks the C library that it would ask for otherwise.
  const target = join(out, "mockbuild");
  run("cargo", ["--config", 'target."cfg(windows)".rustflags=["-Ctarget-feature=+crt-static"]', "build", "--release", "--locked", "--target-dir", target, "-p", "presence-discord", "--example", "mock"], root);
  cpSync(join(target, "release/examples/mock.exe"), join(out, "mock.exe"));
}
const bundles = join(src, "target/dist/bundle");
const kinds = windows ? ["nsis"] : ["appimage", "deb", "rpm"];

for (const version of process.argv.slice(2).length ? process.argv.slice(2) : ["0.1.0", "0.1.1", "0.2.0-beta.1"]) {
  copySource();
  setVersion(version);
  // On Windows the programs of all versions share a file name, and cargo does not notice the change.
  const known = join(src, "target/dist/.fingerprint");
  if (existsSync(known)) for (const name of readdirSync(known).filter((n) => n.startsWith("presence-"))) rmSync(join(known, name), { recursive: true });
  for (const kind of kinds) rmSync(join(bundles, kind), { recursive: true, force: true });
  run(process.execPath, ["dev/package.mjs", ...(windows ? [] : ["--bundles", kinds.join()])], join(src, "app"), env);
  for (const kind of kinds)
    for (const file of readdirSync(join(bundles, kind)).filter((f) => /\.(exe|AppImage|deb|rpm)(\.sig)?$/.test(f))) cpSync(join(bundles, kind, file), join(packages, file));

  if (windows && version === "0.1.1") {
    // An engine that gives the right version and then never answers.
    writeFileSync(join(out, "mute.rs"), `#![windows_subsystem = "windows"]
fn main() { if std::env::args().nth(1).as_deref() == Some("--version") { println!("${version}"); } else if std::env::args().nth(1).as_deref() != Some("--quit") { std::thread::sleep(std::time::Duration::from_secs(600)); } }`);
    const engine = join(src, "app/src-tauri/binaries/presence-engine-x86_64-pc-windows-msvc.exe");
    run("rustc", ["-O", "-Ctarget-feature=+crt-static", "-o", engine, join(out, "mute.rs")], out);
    rmSync(join(bundles, "nsis"), { recursive: true, force: true });
    run(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", "build", "--ci", "--bundles", "nsis", "--config", "src-tauri/tauri.package.json", "--", "--locked", "--profile", "dist"], join(src, "app"), env);
    const mute = join(packages, "mute_x64-setup.exe");
    cpSync(join(bundles, "nsis", readdirSync(join(bundles, "nsis")).find((f) => f.endsWith("-setup.exe"))), mute);
    if (!real) tauri("signer", "sign", "-f", key, "-p", "test", "--app-version", version, mute);
  }
}
console.log(readdirSync(packages).join("\n"));
