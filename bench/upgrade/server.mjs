// Stands in for github.com during the upgrade test: node server.mjs <folder> [port]
//
// The folder has the packages, a certificate (server.pem, server.key) and mode.json, which is read
// for every request:
//   stable, beta   file of the package that the channel offers, or null
//   claim          version the feed names, if it should differ from the package's
//   fault          "down" | "changed" | "cut" (the connection breaks in the middle, once)
//                  | "stall" (nothing more comes after the middle, once)
//   speed          bytes per second
// Like GitHub, it sends downloads on to another host name.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:https";
import { join } from "node:path";

const folder = process.argv[2];
const port = Number(process.argv[3] ?? 443);
const mode = () => JSON.parse(readFileSync(join(folder, "mode.json"), "utf8"));
const note = (line) => appendFileSync(join(folder, "requests.txt"), `${line}\n`);
const versionOf = (file) => /_(\d+\.\d+\.\d+[^_]*)_/.exec(file)?.[1] ?? "0.1.1";
let faulted = "";

createServer({ cert: readFileSync(join(folder, "server.pem")), key: readFileSync(join(folder, "server.key")) }, async (q, a) => {
  const m = mode();
  const host = q.headers.host.split(":")[0];
  note(`${q.method} ${host}${q.url} range=${q.headers.range ?? "-"} agent=${q.headers["user-agent"] ?? "-"}`);
  if (m.fault === "down") return a.writeHead(503).end();
  if (host === "github.com") return a.writeHead(302, { location: `https://release-assets.githubusercontent.com${port === 443 ? "" : `:${port}`}${q.url}` }).end();

  const name = decodeURIComponent(q.url.split("/").pop());
  const channel = /^(stable|beta)\.json$/.exec(name)?.[1];
  if (channel) {
    const file = m[channel];
    if (!file) return a.end(JSON.stringify({ version: "0.0.0", notes: "", platforms: {} }));
    // The feed of a real release, as its workflow writes it.
    if (existsSync(join(folder, `${file}.json`)) && !m.claim) return a.end(readFileSync(join(folder, `${file}.json`)));
    const version = m.claim ?? versionOf(file);
    const entry = { signature: readFileSync(join(folder, `${file}.sig`), "utf8"), url: `https://github.com/RChefo/Presence-Studio/releases/download/v${version}/${encodeURIComponent(file)}` };
    const keys = file.endsWith(".deb") ? ["linux-x86_64-deb"] : file.endsWith(".rpm") ? ["linux-x86_64-rpm"] : file.endsWith(".AppImage") ? ["linux-x86_64"] : ["windows-x86_64"];
    return a.end(JSON.stringify({ version, notes: m.notes ?? "### Added\n\n- **Automatic updates** with a changelog\n- A quieter tray icon\n\n### Fixed\n\n- The timer kept its time after sleep", pub_date: "2026-12-26T09:00:00Z", platforms: Object.fromEntries(keys.map((k) => [k, entry])) }));
  }

  const all = readFileSync(join(folder, name));
  if (m.fault === "changed") all[all.length >> 1] ^= 0xff;
  const from = Number(/^bytes=(\d+)-/.exec(q.headers.range ?? "")?.[1] ?? 0);
  a.writeHead(from ? 206 : 200, { "content-length": all.length - from, "content-type": "application/octet-stream" });
  const size = 64 * 1024;
  for (let at = from; at < all.length; at += size) {
    if ((m.fault === "cut" || m.fault === "stall") && faulted !== m.fault && at > all.length / 2) {
      faulted = m.fault;
      note(`fault ${m.fault} at ${at}`);
      return m.fault === "cut" ? a.destroy() : undefined;
    }
    if (a.destroyed) return note(`left at ${at}`);
    a.write(all.subarray(at, at + size));
    if (m.speed) await new Promise((r) => setTimeout(r, (size / m.speed) * 1000));
  }
  a.end();
}).listen(port, "127.0.0.1", () => note("listening"));
