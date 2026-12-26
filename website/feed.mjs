// Writes the update files that installed copies ask for: node feed.mjs <releases.json> <out folder>
//
// `releases.json` is what `gh api repos/<owner>/<name>/releases` returns. Only published releases
// count. `stable.json` names the newest full release, `beta.json` the newest of all. The workflow
// updates.yml puts both into the release "updates", next to the releases with the packages. The
// app checks the signature of each package before it installs it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// GitHub writes a dot for each space in a file name, so only the end counts.
const systems = {
  "windows-x86_64": /_x64-setup\.exe$/,
  "windows-aarch64": /_arm64-setup\.exe$/,
  "darwin-aarch64": /_aarch64\.app\.tar\.gz$/,
  "darwin-x86_64": /_x64\.app\.tar\.gz$/,
  "linux-x86_64": /_amd64\.AppImage$/,
  "linux-aarch64": /_aarch64\.AppImage$/,
  "linux-x86_64-deb": /_amd64\.deb$/,
  "linux-aarch64-deb": /_arm64\.deb$/,
  "linux-x86_64-rpm": /\.x86_64\.rpm$/,
  "linux-aarch64-rpm": /\.aarch64\.rpm$/,
};

/** Order of two versions. 1.0.0-beta.2 comes before 1.0.0. */
export function compare(a, b) {
  const split = (v) => {
    const [main, pre = ""] = v.replace(/^v/, "").split(/-(.*)/s);
    return { main: main.split(".").map(Number), pre: pre ? pre.split(".") : [] };
  };
  const [x, y] = [split(a), split(b)];
  for (let i = 0; i < 3; i++) if (x.main[i] !== y.main[i]) return x.main[i] - y.main[i];
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === q) continue;
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    const [n, m] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (n && m) return p - q;
    if (n !== m) return n ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/** The update file for a release, or null if it has no signed package. */
export async function entry(release, signature) {
  const platforms = {};
  for (const [system, name] of Object.entries(systems)) {
    const file = release.assets.find((a) => name.test(a.name));
    const sig = file && release.assets.find((a) => a.name === `${file.name}.sig`);
    if (sig) platforms[system] = { url: file.browser_download_url, signature: (await signature(sig)).trim() };
  }
  if (!Object.keys(platforms).length) return null;
  return { version: release.tag_name.replace(/^v/, ""), notes: release.body ?? "", pub_date: release.published_at, platforms };
}

/** What a channel says before it has a release: nothing that is newer than any copy. */
export const nothing = { version: "0.0.0", notes: "", platforms: {} };

export async function feeds(releases, signature) {
  const out = releases.filter((r) => !r.draft && /^v\d+\.\d+\.\d+/.test(r.tag_name)).sort((a, b) => compare(b.tag_name, a.tag_name));
  const newest = async (list) => {
    for (const r of list) {
      const e = await entry(r, signature);
      if (e) return e;
    }
    return null;
  };
  return { stable: await newest(out.filter((r) => !r.prerelease)), beta: await newest(out) };
}

/** The content of a file of a release. Those of a private repository are only there for a token. */
export async function load(asset, token = process.env.GH_TOKEN) {
  const headers = { accept: "application/octet-stream", ...(token && { authorization: `Bearer ${token}` }) };
  const answer = await fetch(asset.url, { headers });
  if (!answer.ok) throw new Error(`${asset.name}: ${answer.status}`);
  return answer.text();
}

if (process.argv[1] === import.meta.filename) {
  const [, , file, folder] = process.argv;
  mkdirSync(folder, { recursive: true });
  for (const [channel, data] of Object.entries(await feeds(JSON.parse(readFileSync(file, "utf8")), load))) {
    writeFileSync(join(folder, `${channel}.json`), JSON.stringify(data ?? nothing, null, 1));
    console.log(`${channel}: ${data ? `${data.version} for ${Object.keys(data.platforms).join(", ")}` : "nothing yet"}`);
  }
}
