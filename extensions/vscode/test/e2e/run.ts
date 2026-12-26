/**
 * Runs `suite.ts` inside a real editor with empty settings, in a temporary folder.
 *
 * Usage: node test/e2e/run.ts [folder of the extension] [version, such as 1.80.0]
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";
import { build } from "esbuild";
import { program } from "../../../testing/engine.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const [extension = here("../../"), version = "stable"] = process.argv.slice(2);
const temp = mkdtempSync(join(tmpdir(), "ps-vscode-"));

const suite = join(temp, "suite.cjs");
await build({
  entryPoints: [here("suite.ts")],
  outfile: suite,
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["vscode"],
  define: { "import.meta.url": JSON.stringify(new URL("../../../testing/engine.ts", import.meta.url).href) },
});

const project = join(temp, "demo-project");
const data = join(temp, "data");
mkdirSync(project);
mkdirSync(data);
writeFileSync(join(project, "main.rs"), "fn main() {\n    println!();\n}\n");
writeFileSync(join(project, "secret.txt"), "nothing\n");
const cell = { cell_type: "code", metadata: {}, source: ["1"], outputs: [], execution_count: null };
const metadata = { language_info: { name: "python" } };
writeFileSync(join(project, "study.ipynb"), JSON.stringify({ cells: [cell], metadata, nbformat: 4, nbformat_minor: 5 }));

try {
  await runTests({
    version,
    cachePath: process.env.VSCODE_CACHE ?? join(tmpdir(), "ps-vscode-cache"),
    extensionDevelopmentPath: extension,
    extensionTestsPath: suite,
    extensionTestsEnv: { PRESENCE_STUDIO_DIR: data, PRESENCE_ENGINE: program("engine") },
    launchArgs: [
      project,
      "--disable-extensions",
      "--disable-gpu",
      "--disable-telemetry",
      "--disable-updates",
      `--user-data-dir=${join(temp, "user")}`,
      `--extensions-dir=${join(temp, "extensions")}`,
    ],
  });
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
