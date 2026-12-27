// Packs the programs in target/dist as a preview that installs beside a release: node dev/preview.mjs
// Run dev/package.mjs first. The result stays in target/preview and is never published.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const makensis = join(process.env.LOCALAPPDATA, "tauri/NSIS/makensis.exe");
if (!existsSync(makensis)) throw new Error("NSIS is missing. Tauri downloads it when dev/package.mjs runs");
const label = `redesign ${git("rev-parse", "--short", "HEAD")}`;
const folder = join(root, "target/preview");
mkdirSync(folder, { recursive: true });
const marker = join(folder, "preview.txt");
writeFileSync(marker, `Presence Studio Preview, ${label}. With this file here, all data stays in the folder "data" beside the programs.\r\n`);
const out = join(folder, "Presence Studio Preview setup.exe");
const define = { ROOT: root, BIN: join(root, "target/dist"), MARKER: marker, OUT: out, LABEL: label };
execFileSync(makensis, ["/V2", ...Object.entries(define).map(([k, v]) => `/D${k}=${v}`), join(root, "app/src-tauri/installer/preview.nsi")], { stdio: "inherit" });
console.log(out, Math.round(statSync(out).size / 1024) + " KB", label);
