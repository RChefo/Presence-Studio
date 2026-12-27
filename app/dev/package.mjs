// Builds the installers: node dev/package.mjs [--target <triple>] [--bundles nsis,…] [--portable]
//
// The engine and the bridge are built first and handed to Tauri as companions of the interface.
// Updates are signed only when TAURI_SIGNING_PRIVATE_KEY and PRESENCE_STUDIO_UPDATE_KEY are set.
// Copies look for them in the releases of the repository, or in PRESENCE_STUDIO_UPDATE_FEED.
//
// PRESENCE_STUDIO_APP_ID is the Discord application that everyone uses by default. It can also stand
// in the file .discord-app, which git ignores: Discord's terms keep it out of public source code.
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const app = join(root, "app");
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const run = (program, list, cwd = root) => execFileSync(program, list, { cwd, stdio: "inherit" });

const host = /host: (\S+)/.exec(execFileSync("rustc", ["-vV"], { encoding: "utf8" }))[1];
const target = option("--target") ?? host;
const windows = target.includes("windows");
const exe = windows ? ".exe" : "";
const universal = target === "universal-apple-darwin";
const parts = universal ? ["aarch64-apple-darwin", "x86_64-apple-darwin"] : [target];
const cross = target !== host;
const { version } = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));

// A variable that a workflow does not have arrives as an empty text.
for (const name of ["PRESENCE_STUDIO_UPDATE_KEY", "PRESENCE_STUDIO_UPDATE_FEED"]) if (!process.env[name]) delete process.env[name];
const repository = /REPOSITORY: &str = "(.+)"/.exec(readFileSync(join(root, "crates/link/src/product.rs"), "utf8"))[1];
if (process.env.PRESENCE_STUDIO_UPDATE_KEY) process.env.PRESENCE_STUDIO_UPDATE_FEED ??= `${repository}/releases/download/updates/{channel}.json`;

const kept = join(root, ".discord-app");
const id = process.env.PRESENCE_STUDIO_APP_ID?.trim() || (existsSync(kept) ? readFileSync(kept, "utf8").trim() : "");
if (id && !/^\d{17,20}$/.test(id)) throw new Error("PRESENCE_STUDIO_APP_ID is not an application ID");
if (id) process.env.PRESENCE_STUDIO_APP_ID = id;
else console.warn("No PRESENCE_STUDIO_APP_ID: this build will ask every user for a Discord application of their own");

const binaries = join(app, "src-tauri/binaries");
rmSync(binaries, { recursive: true, force: true });
mkdirSync(binaries, { recursive: true });
// Microsoft's runtime is not part of Windows, so it goes into the programs. Tauri does the same for the interface.
const whole = windows ? ["--config", 'target."cfg(windows)".rustflags=["-Ctarget-feature=+crt-static"]'] : [];
const built = (triple, name) => join(root, "target", cross ? triple : "", "dist", name + exe);
for (const triple of parts) {
  run("cargo", ["build", "--locked", "--profile", "dist", "-p", "presence-engine", "-p", "presence-bridge", ...whole, ...(cross ? ["--target", triple] : [])]);
  for (const name of ["presence-engine", "presence-bridge"]) copyFileSync(built(triple, name), join(binaries, `${name}-${triple}${exe}`));
}
if (universal)
  for (const name of ["presence-engine", "presence-bridge"])
    run("lipo", ["-create", ...parts.map((t) => join(binaries, `${name}-${t}`)), "-output", join(binaries, `${name}-${target}`)]);

const config = ["--config", "src-tauri/tauri.package.json"];
const key = process.env.PRESENCE_STUDIO_UPDATE_KEY;
if (key && process.env.TAURI_SIGNING_PRIVATE_KEY)
  config.push("--config", JSON.stringify({ bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey: key, endpoints: [], requireSignedVersion: true } } }));
const bundles = option("--bundles") ?? (windows ? "nsis" : target.includes("apple") ? "app,dmg" : "deb,rpm,appimage");
run(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", "build", "--ci", "--bundles", bundles, ...(cross ? ["--target", target] : []), ...config, "--", "--locked", "--profile", "dist"], app);

// Cargo can take a program of another version for current. The updater trusts these numbers.
if (!cross)
  for (const name of ["presence-studio", "presence-engine", "presence-bridge"]) {
    const says = execFileSync(built(target, name), ["--version"], { encoding: "utf8" }).trim();
    if (says !== version) throw new Error(`${name} is ${says} and not ${version}. Remove target/dist and build again`);
  }
if (id && !parts.every((t) => readFileSync(join(binaries, `presence-engine-${t}${exe}`), "latin1").includes(id)))
  throw new Error("The engine does not hold the Discord application");
if (windows)
  for (const name of ["presence-studio", "presence-engine", "presence-bridge"])
    if (/vcruntime|msvcp/i.test(readFileSync(built(target, name), "latin1"))) throw new Error(`${name} would not start on a fresh Windows`);

if (windows && args.includes("--portable")) {
  const name = `presence-studio-${version}-portable-${target.split("-")[0]}`;
  const folder = join(root, "target/portable", name);
  rmSync(join(root, "target/portable"), { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const p of ["presence-studio", "presence-engine", "presence-bridge"]) copyFileSync(built(target, p), join(folder, p + exe));
  for (const f of ["LICENSE-MIT", "LICENSE-APACHE", "THIRD_PARTY_NOTICES.md"]) cpSync(join(root, f), join(folder, f));
  writeFileSync(join(folder, "portable.txt"), "With this file here, all data stays in the folder \"data\" beside the programs.\r\n");
  const zip = join(root, "dist", `${name}.zip`);
  rmSync(zip, { force: true });
  mkdirSync(join(root, "dist"), { recursive: true });
  // Windows has bsdtar, which writes zip files.
  run(join(process.env.SystemRoot, "System32/tar.exe"), ["-a", "-c", "-f", zip, name], join(root, "target/portable"));
}
