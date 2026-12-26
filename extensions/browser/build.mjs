/**
 * Builds both browsers from one source.
 *
 *   node build.mjs             unpacked folders in build/, for "Load unpacked"
 *   node build.mjs --package   also the ZIP files for the stores in dist/extensions/
 */

import { build } from "esbuild";
import { zipSync } from "fflate";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const json = async (path) => JSON.parse(await readFile(here(path), "utf8"));
const product = await json("../product.json");
const { version } = await json("package.json");

const icons = Object.fromEntries([16, 32, 48, 128].map((size) => [size, `icons/${size}.png`]));
const common = {
  manifest_version: 3,
  name: "__MSG_name__",
  description: "__MSG_description__",
  default_locale: "en",
  version,
  homepage_url: product.repository,
  icons,
  action: { default_popup: "popup.html", default_title: "__MSG_name__", default_icon: icons },
  permissions: ["activeTab", "alarms", "nativeMessaging", "scripting", "storage"],
  optional_host_permissions: ["*://*/*"],
  incognito: "not_allowed",
};

export const manifests = {
  chromium: { ...common, minimum_chrome_version: "123", background: { service_worker: "background.js" } },
  firefox: {
    ...common,
    background: { scripts: ["background.js"] },
    browser_specific_settings: {
      gecko: {
        id: product.firefoxId,
        strict_min_version: "140.0",
        data_collection_permissions: { required: ["browsingActivity", "websiteContent"] },
      },
    },
  },
};

/** Write one unpacked extension. Tests pass a changed manifest or source. */
export async function buildTo(folder, manifest, options = {}) {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await build({
    entryPoints: ["background", "content", "popup"].map((name) => here(`src/${name}.ts`)),
    outdir: folder,
    bundle: true,
    minify: true,
    format: "iife",
    target: ["chrome123", "firefox140"],
    logLevel: "warning",
    ...options,
  });
  for (const name of ["popup.html", "popup.css"]) await cp(here(`src/${name}`), join(folder, name));
  for (const name of ["_locales", "icons"]) await cp(here(name), join(folder, name), { recursive: true });
  await writeFile(join(folder, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

async function zip(folder, file) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = {};
  for (const entry of entries.filter((e) => e.isFile()).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(entry.parentPath, entry.name);
    // A fixed date, so the same source always gives the same file.
    files[path.slice(folder.length + 1).replaceAll("\\", "/")] = [await readFile(path), { mtime: "2026-01-01T00:00:00" }];
  }
  await writeFile(file, zipSync(files, { level: 9 }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const licence = here("../vscode/LICENSE");
  for (const [name, manifest] of Object.entries(manifests)) {
    const folder = here(`build/${name}`);
    await buildTo(folder, manifest);
    await cp(licence, join(folder, "LICENSE"));
    if (process.argv.includes("--package")) {
      await mkdir(here("../../dist/extensions"), { recursive: true });
      await zip(folder, here(`../../dist/extensions/${product.slug}-${name}-${version}.zip`));
    }
    // The key gives the unpacked extension a fixed ID that debug builds of the bridge know.
    // Stores do not accept it, so it is added after packing.
    if (name === "chromium") {
      await writeFile(join(folder, "manifest.json"), `${JSON.stringify({ ...manifest, key: product.devKey }, null, 2)}\n`);
    }
  }
}
