import { homedir } from "node:os";
import * as vscode from "vscode";
import { Pacer, permitted } from "../../shared/report.ts";
import { isExcluded } from "./exclude.ts";
import { Link, dataDir } from "./link.ts";
import { t, type Key } from "./messages.ts";
import { VARS, cleanWorkspaceName, languageNames, type Report, type Values } from "./report.ts";

/** Documents a person works on. Others are output, comments, chat inputs and the like. */
const WORK = new Set(["file", "untitled", "git", "vscode-notebook-cell", "vscode-remote", "vscode-vfs"]);
/** After this long without a change, the user is reading. */
const EDITING_MS = 2 * 60_000;

type Status = "on" | "off" | "offline" | "refused" | "paused" | "excluded";
const ICONS: Record<Status, string> = {
  on: "broadcast",
  off: "circle-slash",
  offline: "debug-disconnect",
  refused: "warning",
  paused: "debug-pause",
  excluded: "eye-closed",
};

const settings = () => vscode.workspace.getConfiguration("presenceStudio");
const pathOf = (uri: vscode.Uri) => (uri.scheme === "file" ? uri.fsPath : uri.path);

class Reporter implements vscode.Disposable {
  private readonly link = new Link(dataDir(), vscode.env.appName, () => this.linkChanged());
  private readonly pacer = new Pacer<Report>(() => this.report(), (r) => this.sent(r));
  private readonly item: vscode.StatusBarItem;
  private readonly subscriptions: vscode.Disposable[] = [];
  private names: Map<string, string> | undefined;
  private lastSent: Report | undefined;
  private lastEdit = 0;
  private editTimer: NodeJS.Timeout | undefined;
  private paused = false;
  private excluded = false;

  constructor() {
    this.item = vscode.window.createStatusBarItem("presenceStudio.status", vscode.StatusBarAlignment.Right, -100);
    this.item.name = t("name");
    const { window, workspace, debug, commands, extensions } = vscode;
    const poke = () => this.pacer.poke();
    this.subscriptions.push(
      this.item,
      commands.registerCommand("presenceStudio.pause", () => this.setPaused(true)),
      commands.registerCommand("presenceStudio.resume", () => this.setPaused(false)),
      window.onDidChangeWindowState(poke),
      window.onDidChangeActiveTextEditor(poke),
      window.onDidChangeActiveNotebookEditor(poke),
      window.onDidChangeTextEditorSelection(() => this.link.policy.vars.has("line") && poke()),
      workspace.onDidChangeTextDocument((e) => this.edited(e)),
      workspace.onDidOpenTextDocument(poke), // also after the language was changed
      workspace.onDidChangeWorkspaceFolders(() => this.apply()),
      workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("presenceStudio") && this.apply()),
      debug.onDidChangeActiveDebugSession(poke),
      extensions.onDidChange(() => (this.names = undefined)),
    );
    this.apply();
  }

  dispose(): void {
    clearTimeout(this.editTimer);
    this.link.stop();
    this.pacer.stop();
    this.subscriptions.forEach((s) => s.dispose());
  }

  // ---- what the user decided ----

  private setPaused(on: boolean): Thenable<void> {
    // A setting reaches every window of this editor.
    return settings().update("paused", on, vscode.ConfigurationTarget.Global);
  }

  private isExcluded(names: string[], uris: vscode.Uri[]): boolean {
    const rules = settings().get<unknown>("excludedWorkspaces");
    return Array.isArray(rules) && isExcluded(rules, { names, paths: uris.map(pathOf) }, homedir());
  }

  private apply(): void {
    const { workspaceFolders = [], workspaceFile, name } = vscode.workspace;
    const names = [name, cleanWorkspaceName(name), ...workspaceFolders.map((f) => f.name)];
    const uris = workspaceFolders.map((f) => f.uri);
    if (workspaceFile?.scheme === "file") uris.push(workspaceFile);
    this.paused = settings().get("paused") === true;
    this.excluded = this.isExcluded(names.filter((n) => n !== undefined), uris);
    if (this.paused || this.excluded) {
      this.link.stop();
      this.pacer.stop();
    } else {
      this.link.start();
      this.pacer.poke();
    }
    this.show();
  }

  // ---- reporting ----

  private linkChanged(): void {
    if (this.link.state !== "connected") this.lastSent = undefined;
    // The engine forgets a report when the policy changes, so it is sent again.
    this.pacer.forget();
    this.pacer.poke();
    this.show();
  }

  private edited(e: vscode.TextDocumentChangeEvent): void {
    if (!e.contentChanges.length || !WORK.has(e.document.uri.scheme)) return;
    if (e.document !== vscode.window.activeTextEditor?.document) return;
    const wasEditing = this.isEditing();
    this.lastEdit = Date.now();
    this.editTimer ??= setTimeout(() => this.stillEditing(), EDITING_MS);
    if (!wasEditing) this.pacer.poke();
  }

  private isEditing(): boolean {
    return Date.now() - this.lastEdit < EDITING_MS;
  }

  /** One timer covers any number of key presses. */
  private stillEditing(): void {
    this.editTimer = undefined;
    const left = this.lastEdit + EDITING_MS - Date.now();
    if (left > 0) this.editTimer = setTimeout(() => this.stillEditing(), left);
    else this.pacer.poke();
  }

  private report(): Report | undefined {
    const { state, policy } = this.link;
    if (state !== "connected" || !policy.enabled) return undefined;
    return { active: vscode.window.state.focused, vars: permitted(this.values(), policy.vars) };
  }

  private values(): Values {
    const { workspace, window, debug } = vscode;
    const folders = workspace.workspaceFolders ?? [];
    const values: Values = { workspace: cleanWorkspaceName(workspace.name) };

    const notebook = window.activeNotebookEditor;
    const editor = window.activeTextEditor;
    const uri = notebook?.notebook.uri ?? editor?.document.uri;
    const working = uri && (notebook || WORK.has(uri.scheme)) && !this.isExcluded([], [uri]);
    if (!working) return folders.length === 1 ? { ...values, project: folders[0]?.name } : values;

    const cell = notebook && notebook.notebook.cellCount > 0 ? notebook.notebook.cellAt(notebook.selection.start) : undefined;
    const document = cell?.document ?? editor?.document;
    values.project = workspace.getWorkspaceFolder(uri)?.name;
    values.filename = uri.path.split("/").pop();
    if (document) values.language = this.languageName(document.languageId);
    // A line inside a notebook cell says nothing about the file.
    if (editor && !notebook) values.line = String(editor.selection.active.line + 1);
    values.editing = t(debug.activeDebugSession ? "editing.debugging" : this.isEditing() ? "editing.editing" : "editing.viewing");
    return values;
  }

  private languageName(id: string): string {
    this.names ??= languageNames(
      vscode.extensions.all.flatMap((e) => (e.packageJSON as { contributes?: { languages?: unknown[] } })?.contributes?.languages ?? []),
    );
    return this.names.get(id) ?? id;
  }

  private sent(report: Report): void {
    this.link.send(report);
    this.lastSent = report;
    this.show();
  }

  // ---- status bar ----

  private status(): Status {
    if (this.paused) return "paused";
    if (this.excluded) return "excluded";
    if (this.link.state !== "connected") return this.link.state;
    return this.link.policy.enabled ? "on" : "off";
  }

  private show(): void {
    const status = this.status();
    const text = t(`status.${status}`);
    const why = t(`why.${status}`);
    this.item.text = `$(${ICONS[status]}) ${text}`;
    this.item.accessibilityInformation = { label: `${text}. ${why}`, role: "button" };
    this.item.command = this.paused ? "presenceStudio.resume" : "presenceStudio.pause";

    const tip = new vscode.MarkdownString();
    tip.appendText(why);
    if (status === "on") {
      const vars = this.lastSent?.vars ?? {};
      const lines = VARS.filter((name) => vars[name]).map((name) => `${t(`var.${name}` as Key)}: ${vars[name]}`);
      tip.appendMarkdown("\n\n").appendText(lines.length ? t("sending") : t("sending.nothing"));
      for (const line of lines) tip.appendMarkdown("\n- ").appendText(line);
    }
    tip.appendMarkdown("\n\n").appendText(t(this.paused ? "click.resume" : "click.pause"));
    this.item.tooltip = tip;
    this.item.show();
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(new Reporter());
}
