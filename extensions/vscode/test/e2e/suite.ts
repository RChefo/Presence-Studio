/** Runs inside the editor, next to the extension, against a real engine. */

import assert from "node:assert/strict";
import * as vscode from "vscode";
import { Engine, until } from "../../../testing/engine.ts";

const settings = () => vscode.workspace.getConfiguration("presenceStudio");
const set = (key: string, value: unknown) => settings().update(key, value, vscode.ConfigurationTarget.Global);

export async function run(): Promise<void> {
  const step = (name: string) => console.log(`- ${name}`);
  const engine = new Engine(process.env.PRESENCE_STUDIO_DIR);
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  assert.ok(folder);
  const open = async (name: string) =>
    vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.joinPath(folder, name)));

  try {
    console.log(`${vscode.env.appName} ${vscode.version}`);
    const extension = vscode.extensions.getExtension("rchefo.presence-studio");
    assert.ok(extension);
    await until("activation without being asked", () => extension.isActive);
    const editor = await open("main.rs");

    step("finds an engine that starts later, under the name of the editor");
    await engine.start();
    await until("the source", async () => (await engine.state()).sources.length === 1);
    const [source] = (await engine.state()).sources;
    assert.deepEqual([source.kind, source.name, source.allowed], ["editor", vscode.env.appName, false]);

    step("reports only what is allowed");
    await engine.change((s) => (s.integrations.editor = true));
    let state = await engine.expect("harmless values", { language: "Rust", line: "1", editing: "Viewing" });
    for (const name of ["filename", "project", "workspace"]) assert.equal(state.values[name], undefined);
    await engine.change((s) => (s.allowed = ["filename", "project", "workspace"]));
    await engine.expect("everything", { filename: "main.rs", project: "demo-project", workspace: "demo-project" });

    step("follows the cursor and changes");
    editor.selection = new vscode.Selection(2, 0, 2, 0);
    await engine.expect("the line", { line: "3" });
    await editor.edit((e) => e.insert(new vscode.Position(0, 0), "// x\n"));
    await engine.expect("editing", { editing: "Editing" });

    step("understands notebooks");
    const book = await vscode.workspace.openNotebookDocument(vscode.Uri.joinPath(folder, "study.ipynb"));
    await vscode.window.showNotebookDocument(book);
    state = await engine.expect("the notebook", { filename: "study.ipynb", project: "demo-project" });
    assert.equal(state.values.line, undefined);

    step("keeps an excluded file private");
    await set("excludedWorkspaces", [vscode.Uri.joinPath(folder, "secret.txt").fsPath]);
    await open("secret.txt");
    await engine.expect("no file", { filename: undefined, language: undefined, project: "demo-project" });

    step("keeps an excluded workspace private");
    await open("main.rs");
    await engine.expect("the file again", { filename: "main.rs" });
    await set("excludedWorkspaces", ["demo-*"]);
    await until("the withdrawal", async () => (await engine.state()).sources.length === 0);
    await set("excludedWorkspaces", undefined);
    await engine.expect("the file after that", { filename: "main.rs" });

    step("pauses and resumes");
    await vscode.commands.executeCommand("presenceStudio.pause");
    await until("the pause", async () => (await engine.state()).sources.length === 0);
    assert.equal(settings().get("paused"), true);
    await vscode.commands.executeCommand("presenceStudio.resume");
    await engine.expect("the file after the pause", { filename: "main.rs" });

    step("comes back after the engine was restarted");
    await engine.stop();
    await engine.start();
    await engine.expect("the file from the new engine", { filename: "main.rs", language: "Rust" });
  } finally {
    await vscode.commands.executeCommand("workbench.action.files.revert");
    await engine.stop();
  }
}
