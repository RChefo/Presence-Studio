import type { Profile } from "@bindings/Profile";
import { EngineError } from "@/engine/client";
import { resetDrafts } from "@/engine/draft";
import { call, get, set } from "@/engine/store";
import { t } from "@/i18n";
import { readFile, writeFile } from "@/lib/library-file";
import { openFile, saveFile } from "@/lib/native";
import { attempt, fail, say } from "@/ui/toast";

const fileName = (name: string) => `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "profile"}.json`;

export const exportProfiles = (profiles: Profile[]) =>
  attempt(async () => {
    const name = profiles.length === 1 ? fileName(profiles[0]!.name) : "presence-studio-profiles.json";
    if (await saveFile(t.profiles.exportTitle, name, writeFile({ profiles }))) say(t.profiles.exported);
  });

export const exportTemplate = (p: Profile) =>
  attempt(async () => {
    const { writeTemplate } = await import("@/templates/format");
    const text = `${JSON.stringify(writeTemplate(p.name, p.icon, p.subject, p.activity), null, 2)}\n`;
    if (await saveFile(t.templates.share, fileName(p.name), text)) say(t.profiles.exported);
  });

export const exportEverything = () =>
  attempt(async () => {
    if (await saveFile(t.profiles.exportTitle, "presence-studio.json", writeFile(get().library, { shortcuts: true }))) say(t.profiles.exported);
  });

/** Ask for a file. `null` when nothing was chosen or it is not ours. */
export async function chooseImport() {
  try {
    const text = await openFile(t.profiles.importTitle);
    if (text === null) return null;
    const library = readFile(text);
    if (!library) fail(new Error("unknown file"), t.profiles.importUnknown);
    return library;
  } catch (error) {
    fail(error, t.profiles.importFailed);
    return null;
  }
}

export async function importLibrary(library: NonNullable<ReturnType<typeof readFile>>, replace: boolean) {
  try {
    await call("import", { library, replace });
    resetDrafts();
    set(await call("load"));
  } catch (error) {
    return fail(error, t.profiles.importFailed, error instanceof EngineError && error.code === "invalid" ? t.profiles.importRefused : undefined);
  }
  // Replacing brings the automations back as they were. Only added ones arrive switched off.
  say(t.profiles.imported(library.profiles.length), {
    description: replace ? t.profiles.importedPaused : library.rules.length ? t.profiles.importedRules : undefined,
    action: replace ? { label: t.studio.resume, run: () => void attempt(() => call("resume")) } : undefined,
  });
}
