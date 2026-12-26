import { build } from "esbuild";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

await build({
  entryPoints: [here("src/extension.ts")],
  outfile: here("out/extension.js"),
  bundle: true,
  minify: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  external: ["vscode"],
  logLevel: "warning",
});

if (process.argv.includes("--package")) {
  const { createVSIX } = await import("@vscode/vsce");
  const { name, version } = JSON.parse(await readFile(here("package.json"), "utf8"));
  const folder = here("../../dist/extensions/");
  await mkdir(folder, { recursive: true });
  const packagePath = `${folder}${name}-vscode-${version}.vsix`;
  await createVSIX({ cwd: here("."), packagePath, dependencies: false });
}
