// Writes THIRD_PARTY_NOTICES.md (a list) and THIRD_PARTY_LICENSES.txt (the full texts that ship
// with the app) from what is really built in: node dev/notices.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const run = (program, args) => execFileSync(program, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
const texts = (folder) =>
  readdirSync(folder)
    .filter((f) => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(f) && !/\.(rs|js|ts|json)$/.test(f))
    .sort()
    .flatMap((f) => {
      try {
        return [readFileSync(join(folder, f), "utf8").replaceAll("\r\n", "\n").trim()];
      } catch {
        return [];
      }
    });

/** Everything linked into a program, on any of our systems. Tools used only for building are left out. */
function crates() {
  const { packages } = JSON.parse(run("cargo", ["metadata", "--format-version", "1", "--locked"]));
  const by = new Map(packages.map((p) => [`${p.name} ${p.version}`, p]));
  const found = new Set();
  for (const target of ["x86_64-pc-windows-msvc", "aarch64-pc-windows-msvc", "x86_64-apple-darwin", "aarch64-apple-darwin", "x86_64-unknown-linux-gnu"])
    for (const line of run("cargo", ["tree", "--locked", "-e", "normal,no-proc-macro", "--prefix", "none", "--target", target, "-f", "{p}"]).split("\n")) {
      const m = /^(\S+) v(\S+)/.exec(line);
      const p = m && by.get(`${m[1]} ${m[2]}`);
      if (p?.source) found.add(p);
    }
  return [...found].map((p) => ({ name: p.name, version: p.version, license: p.license ?? "see text", url: p.repository ?? `https://crates.io/crates/${p.name}`, authors: p.authors, texts: texts(resolve(p.manifest_path, "..")) }));
}

/** The packages behind the interface, followed through their dependencies. */
function packages() {
  const found = new Map();
  const visit = (name, from) => {
    const folder = [join(from, "node_modules", name), join(from, "..", name), join(from, "../..", name)].find((d) => existsSync(join(d, "package.json")));
    if (!folder) return; // An optional peer that is not installed.
    const real = realpathSync(folder);
    if (found.has(real)) return;
    const p = JSON.parse(readFileSync(join(real, "package.json"), "utf8"));
    if (!name.startsWith("@types/")) found.set(real, { name, version: p.version, license: p.license, url: (p.repository?.url ?? p.repository ?? p.homepage ?? "").replace(/^git\+|\.git$/g, "").replace(/^(github:)?(?=[\w.-]+\/[\w.-]+$)/, "https://github.com/").replace("https://github.com/github:", "https://github.com/"), texts: texts(real) });
    for (const d of Object.keys(p.dependencies ?? {})) visit(d, real);
  };
  const app = join(root, "app");
  for (const d of Object.keys(JSON.parse(readFileSync(join(app, "package.json"), "utf8")).dependencies)) visit(d, app);
  return [...found.values()];
}

/** Some packages name their licence but forgot the file. */
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const BSD = `Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;
const standard = (p) => {
  const text = /\bMIT\b/.test(p.license) ? MIT : p.license === "BSD-3-Clause" ? BSD : null;
  return text ? [`Copyright (c) ${p.authors?.length ? p.authors.join(", ") : `the authors of ${p.name}`}\n\n${text}`] : [];
};

const order = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : 1);
const rust = crates().sort(order);
const js = packages().sort(order);
for (const p of [...rust, ...js]) if (!p.texts.length) p.texts = standard(p);
const extra = JSON.parse(readFileSync(join(root, "app/dev/notices-extra.json"), "utf8")).map((e) => ({ ...e, texts: e.file ? [readFileSync(join(root, e.file), "utf8").trim()] : [] }));

const bad = [...rust, ...js].filter((p) => /\b(A?GPL|SSPL|BUSL|Commons)/i.test(p.license) && !/ OR /i.test(p.license));
if (bad.length) throw new Error(`licences that need a decision: ${bad.map((p) => `${p.name} (${p.license})`).join(", ")}`);

const table = (list) => ["| Name | Version | Licence |", "| --- | --- | --- |", ...list.map((p) => `| [${p.name}](${p.url}) | ${p.version} | ${p.license} |`)].join("\n");
writeFileSync(
  join(root, "THIRD_PARTY_NOTICES.md"),
  `# Third-party notices

Presence Studio contains the work of the projects below. Generated by \`node dev/notices.mjs\` in \`app/\`; do not edit by hand. The full licence texts are in \`THIRD_PARTY_LICENSES.txt\`, which also ships with the app. Tools used only for building and testing are not listed. The extensions contain no third-party code (see \`extensions/NOTICES.md\`).

## Fonts and assets

${table(extra)}

## Interface

${table(js)}

## Programs

Every crate that can end up in a program on Windows, macOS or Linux.

${table(rust)}
`,
);
// Many packages share the same text.
const shared = new Map();
for (const p of [...extra, ...js, ...rust]) for (const t of p.texts) shared.set(t, [...(shared.get(t) ?? []), `${p.name} ${p.version} (${p.license})`]);
const line = "=".repeat(78);
writeFileSync(join(root, "THIRD_PARTY_LICENSES.txt"), [...shared].map(([t, who]) => `${line}\n${[...new Set(who)].join("\n")}\n${line}\n\n${t}\n`).join("\n"));
const none = [...rust, ...js].filter((p) => !p.texts.length).map((p) => `${p.name} (${p.license})`);
console.log(`${rust.length} crates, ${js.length} packages. No licence file in: ${none.join(", ") || "none"}`);
console.log([...new Set([...rust, ...js].map((p) => p.license))].sort().join("\n"));
