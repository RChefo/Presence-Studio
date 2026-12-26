/** What is reported. No editor API here, so all of it can be tested. */

export const VARS = ["project", "workspace", "filename", "language", "line", "editing"] as const;
export type Var = (typeof VARS)[number];
export type Values = Partial<Record<Var, string>>;

export interface Report {
  active: boolean;
  vars: Values;
}

/** `project [SSH: server]` names the server, and `(Workspace)` is a label of the editor. */
export function cleanWorkspaceName(name: string | undefined): string | undefined {
  return name?.replace(/\s*\[[^\]]*\]\s*$/, "").replace(/\s*\(Workspace\)\s*$/, "") || undefined;
}

/** Display names come from the installed languages, so nothing has to be maintained here. */
export function languageNames(contributed: Iterable<unknown>): Map<string, string> {
  const names = new Map([["plaintext", "Plain Text"]]);
  for (const entry of contributed) {
    const { id, aliases } = (entry ?? {}) as { id?: unknown; aliases?: unknown };
    const alias: unknown = Array.isArray(aliases) ? aliases[0] : undefined;
    if (typeof id === "string" && typeof alias === "string" && alias && !alias.startsWith("%") && !names.has(id)) {
      names.set(id, alias);
    }
  }
  return names;
}
