import type { Issue } from "@bindings/Issue";
import { t } from "@/i18n";

/** Texts are cut at Discord's limit. Addresses and button labels would be left out altogether. */
const CUT = ["name", "details", "state", "large.text", "small.text"];
const leftOut = (i: Issue) => i.code === "tooLong" && !CUT.includes(i.field);

/** An issue that has to be solved before the profile goes live. */
export const blocks = (i: Issue) => i.severity === "error" && (i.code !== "tooLong" || leftOut(i));

export function issueText(i: Issue): string {
  if (leftOut(i)) return t.issues.tooLongToSend(i.detail);
  const text = t.issues[i.code] as string | ((detail: string) => string);
  return typeof text === "function" ? text(i.detail) : text;
}

const button = (field: string) => /^buttons\.(\d+)\.(label|url)$/.exec(field);

/** The name of a field as the editor shows it. */
export function fieldName(field: string): string {
  const b = button(field);
  if (b) return b[2] === "label" ? t.editor.buttonLabel(Number(b[1]) + 1) : t.editor.buttonUrl(Number(b[1]) + 1);
  const e = t.editor;
  const names: Record<string, string> = {
    name: e.name, details: e.details, state: e.state, party: e.party, timer: e.timer, buttons: e.buttons, appId: e.ownApp,
    detailsUrl: e.detailsUrl, stateUrl: e.stateUrl, "large.url": e.largeUrl, "small.url": e.smallUrl, "large.src": e.largeImage, "small.src": e.smallImage,
    "large.text": `${e.largeImage}: ${e.hoverText}`, "small.text": `${e.smallImage}: ${e.hoverText}`,
  };
  return names[field] ?? field;
}

/** The identifier of the control for a field, and of its message. */
export const controlId = (field: string) => `edit-${field.replaceAll(".", "-")}`;
export const problemId = (field: string) => `problem-${field.replaceAll(".", "-")}`;
/** These are behind "More options". */
export const inMore = (field: string) => field === "appId" || /url$/i.test(field) && !button(field);
