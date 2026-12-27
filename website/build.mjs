// Builds the website into website/dist: node build.mjs [--serve]
// Plain files with relative links. The documentation comes from the Markdown files of the project.
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { marked } from "marked";

const here = import.meta.dirname;
const root = resolve(here, "..");
const out = join(here, "dist");
const repo = "https://github.com/RChefo/Presence-Studio";
const site = "https://rchefo.github.io/Presence-Studio";
const read = (f) => readFileSync(join(root, f), "utf8");

const sections = {
  "Using it": { guide: ["docs/GUIDE.md", "Guide"], templates: ["docs/TEMPLATES.md", "Templates"], privacy: ["PRIVACY.md", "Privacy"] },
  "How it works": { architecture: ["docs/ARCHITECTURE.md", "Architecture"], systems: ["docs/SYSTEMS.md", "What works where"], performance: ["docs/PERFORMANCE.md", "Performance"], benchmarks: ["docs/BENCHMARKS.md", "Benchmarks"], protocol: ["docs/PROTOCOL.md", "Protocol"] },
  Project: { contributing: ["CONTRIBUTING.md", "Contributing"], security: ["SECURITY.md", "Security"], roadmap: ["ROADMAP.md", "Roadmap"], changelog: ["CHANGELOG.md", "Changes"] },
};
const pages = Object.assign({}, ...Object.values(sections));
const byFile = Object.fromEntries(Object.entries(pages).map(([slug, [file]]) => [file, slug]));

const mark = `<svg viewBox="0 0 256 256" aria-hidden="true"><path fill="#ff6541" d="M56 8h112q48 0 48 48v49a83 83 0 0 0-111 111H56Q8 216 8 168V56Q8 8 56 8Z"/><circle cx="186" cy="186" r="62" fill="#ffcf54"/><circle cx="186" cy="186" r="24" fill="#352040"/></svg>`;
const shell = (title, description, current, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:image" content="${site}/images/social.png"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="icon.png">
<link rel="preload" href="bricolage.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css">
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="top"><div class="bar">
<a class="home" href="index.html"${current === "index" ? ' aria-current="page"' : ""}>${mark}Presence Studio</a>
<nav aria-label="Main">${[["guide", "Guide"], ["privacy", "Privacy"], ["performance", "Performance"]].map(([s, t]) => `<a href="${s}.html"${s === current ? ' aria-current="page"' : ""}>${t}</a>`).join("")}<a href="${repo}">GitHub</a></nav>
</div></header>
${body}
<footer><div class="in"><p>Not affiliated with, endorsed by or sponsored by Discord Inc.<br>Made by RChefo. MIT or Apache 2.0. This page sets no cookies and loads nothing from others.</p>
<nav aria-label="Footer"><a href="guide.html">Documentation</a><a href="${repo}/issues">Report a problem</a><a href="${repo}">Source code</a></nav></div></footer>
</body>
</html>
`;

/** Links between Markdown files become links between pages, everything else goes to GitHub. */
function link(from, href) {
  if (/^(https?:|mailto:|#)/.test(href)) return href;
  const [path, hash] = href.split("#");
  const file = new URL(path, `file:///${from}`).pathname.slice(1);
  const slug = byFile[file];
  return (slug ? `${slug}.html` : `${repo}/blob/main/${file}`) + (hash ? `#${hash}` : "");
}
function render(file) {
  const seen = new Map();
  marked.use({
    renderer: {
      heading({ tokens, depth, text }) {
        const base = text.toLowerCase().replace(/[^\p{L}\p{N} -]/gu, "").trim().replaceAll(" ", "-");
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        return `<h${depth} id="${base}${n ? `-${n}` : ""}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        return `<a href="${link(file, href)}">${this.parser.parseInline(tokens)}</a>`;
      },
    },
  });
  let part = "";
  let n = 0;
  return marked
    .parse(read(file).replace(/<!--.*?-->/gs, ""))
    .replace(/<thead>\s*<tr>(\s*<th[^>]*><\/th>)+\s*<\/tr>\s*<\/thead>/g, "")
    .replace(/<th([^>]*)><\/th>/g, "<td$1></td>")
    .replaceAll("<pre>", '<pre tabindex="0">')
    // Wide tables scroll inside a region that is named after the part they are in.
    .replace(/<h[1-3] id="[^"]*">(.*?)<\/h[1-3]>|<table>|<\/table>/g, (all, heading) => {
      if (heading) return (part = heading.replace(/<[^>]+>/g, "")), all;
      return all === "<table>" ? `<div class="scroll" tabindex="0" role="region" aria-label="${part}, table ${++n}"><table>` : "</table></div>";
    });
}

mkdirSync(join(out, "art"), { recursive: true });
for (const f of ["style.css", "demo.js"]) copyFileSync(join(here, f), join(out, f));
copyFileSync(join(root, "app/src/assets/fonts/bricolage.woff2"), join(out, "bricolage.woff2"));
copyFileSync(join(root, "app/src-tauri/icons/128x128.png"), join(out, "icon.png"));
cpSync(join(root, "docs/images"), join(out, "images"), { recursive: true });
const art = readdirSync(join(root, "art")).filter((f) => f.endsWith(".png") && f !== "presence-studio.png");
for (const f of art) copyFileSync(join(root, "art", f), join(out, "art", f));

const home = readFileSync(join(here, "index.html"), "utf8")
  .replaceAll("{{repo}}", repo)
  .replaceAll("{{download}}", `${repo}/releases/download/v{{version}}`)
  .replaceAll("{{version}}", JSON.parse(read("app/package.json")).version);
writeFileSync(join(out, "index.html"), shell("Presence Studio", "Decide what your Discord profile says you are doing. A free desktop app.", "index", home));

// The README shows it. A badge of our own is there even when a badge service is not.
const release = `v${JSON.parse(read("app/package.json")).version}`;
writeFileSync(join(out, "release.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="106" height="20" role="img" aria-label="release ${release}"><title>release ${release}</title><clipPath id="r"><rect width="106" height="20" rx="3"/></clipPath><g clip-path="url(#r)"><rect width="54" height="20" fill="#302743"/><rect x="54" width="52" height="20" fill="#ffcf62"/></g><g text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="27" y="14" fill="#fff">release</text><text x="80" y="14" fill="#251c33">${release}</text></g></svg>\n`);

for (const [slug, [file, title]] of Object.entries(pages)) {
  const side = Object.entries(sections)
    .map(([name, list]) => `<h2>${name}</h2>${Object.entries(list).map(([s, [, t]]) => `<a href="${s}.html"${s === slug ? ' aria-current="page"' : ""}>${t}</a>`).join("")}`)
    .join("");
  writeFileSync(join(out, `${slug}.html`), shell(`${title}, Presence Studio`, `${title}: documentation of Presence Studio.`, slug, `<div class="docs"><aside><nav aria-label="Documentation">${side}</nav></aside><main id="main"><article>${render(file)}</article></main></div>`));
}
console.log(`website: ${Object.keys(pages).length + 1} pages in ${out}`);

if (process.argv.includes("--serve")) {
  const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".woff2": "font/woff2" };
  createServer((q, a) => {
    const file = join(out, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    try {
      const body = readFileSync(file);
      a.writeHead(200, { "content-type": types[extname(file)] ?? "text/plain" }).end(body);
    } catch {
      a.writeHead(404).end("not found");
    }
  }).listen(5480, "127.0.0.1", () => console.log("http://127.0.0.1:5480/"));
}
