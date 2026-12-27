import type { Var } from "@bindings/Var";
import { t } from "@/i18n";

export interface LivePart {
  name: Var;
  fallback: string | undefined;
  start: number;
  end: number;
}

/** Mirrors parts() in core/vars.rs. Positions use the original input's UTF-16 offsets. */
export function splitLiveText(text: string) {
  const parts: (string | LivePart)[] = [];
  let at = 0;
  for (const match of text.matchAll(/\{\{|\}\}|\{([^{}]*)\}/g)) {
    const [raw, inner] = match;
    const start = match.index;
    if (at < start) parts.push(text.slice(at, start));
    at = start + raw.length;
    if (inner === undefined) {
      parts.push(raw.charAt(0));
      continue;
    }
    const bar = inner.indexOf("|");
    const name = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    if (!Object.hasOwn(t.vars.names, name)) {
      parts.push(raw);
      continue;
    }
    parts.push({ name: name as Var, fallback: bar < 0 ? undefined : inner.slice(bar + 1), start, end: at });
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** Never offer completion inside an escaped brace or an already complete value. */
export function livePrefix(text: string, caret: number) {
  const prefix = /\{+([a-z]*)$/i.exec(text.slice(0, caret));
  if (!prefix || /^[^{}]*\}/.test(text.slice(caret))) return null;
  const word = prefix[1]!;
  return (prefix[0].length - word.length) % 2 ? word : null;
}
