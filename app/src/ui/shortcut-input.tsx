import { XIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { platform } from "@/lib/native";
import { button } from "./button";
import { IconButton } from "./icon-button";
import { Hint, Problem } from "./input";

type Press = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;
/** Why keys cannot be a shortcut that works in every program. */
type Refusal = "bare" | "weak" | "unknown";

const MODIFIERS = ["Control", "Alt", "Shift", "Meta", "AltGraph", "CapsLock", "OS"];

/** `Ctrl+Alt+1`, or why not. `null` while only modifiers are held. */
export function shortcutFrom(e: Press): { keys: string } | { refused: Refusal } | null {
  if (MODIFIERS.includes(e.key)) return null;
  const key =
    /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? /^F([1-9]|1\d|2[0-4])$/.exec(e.code)?.[0] ??
    /^(Space|Arrow(Up|Down|Left|Right))$/.exec(e.code)?.[0];
  if (!key) return { refused: "unknown" };
  const strong = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.metaKey && "Super"].filter(Boolean).length;
  const f = Number(/^F(\d+)$/.exec(key)?.[1] ?? 0);
  // Without a modifier, a key would be taken from every other program. Hardly any keyboard has F13 to F24, so those are free.
  if (!strong && f < 13) return { refused: "bare" };
  // One modifier with a letter is what programs use for themselves.
  if (!f && strong + (e.shiftKey ? 1 : 0) < 2) return { refused: "weak" };
  return { keys: [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super", key].filter(Boolean).join("+") };
}

const SUPER = platform === "macos" ? "⌘" : platform === "windows" ? "Win" : "Super";
export const shortcutText = (s: string) => s.replaceAll("Super", SUPER).replaceAll("Arrow", "").replaceAll("+", " ");

export function ShortcutInput({ id, value, onChange, hint, problem }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  hint: string;
  /** What is wrong with the shortcut that is set. */
  problem?: string;
}) {
  const [recording, setRecording] = useState(false);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const field = useRef<HTMLButtonElement>(null);
  const p = t.profiles;
  const why = refused && { bare: p.shortcutBare(`Ctrl, Alt ${t.automations.or} ${SUPER}`), weak: p.shortcutWeak, unknown: p.shortcutUnknown }[refused];
  const stop = () => {
    setRecording(false);
    setRefused(null);
  };
  return (
    <>
      <div className="flex gap-1">
        <button
          ref={field}
          id={id}
          type="button"
          data-surface=""
          aria-describedby={`${id}-hint ${id}-problem`}
          data-recording={recording || undefined}
          onClick={(e) => {
            // WebKit does not focus a button that is clicked, and the keys go where the focus is.
            e.currentTarget.focus();
            setRecording(true);
          }}
          onBlur={stop}
          onKeyDown={(e) => {
            if (!recording) return;
            if (e.key === "Tab") return stop();
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape") return stop();
            const next = shortcutFrom(e.nativeEvent);
            if (!next) return;
            if ("refused" in next) return setRefused(next.refused);
            onChange(next.keys);
            stop();
          }}
          className={cn(button(), "min-w-36 justify-start data-recording:bg-well data-recording:text-ink data-recording:outline-2 data-recording:outline-focus")}
        >
          {recording ? p.shortcutPress : value ? shortcutText(value) : t.common.none}
        </button>
        {value && !recording && (
          <IconButton
            label={`${t.common.remove}: ${p.shortcut}`}
            onClick={() => {
              onChange("");
              field.current?.focus();
            }}
          >
            <XIcon />
          </IconButton>
        )}
      </div>
      <Hint id={`${id}-hint`}>{hint}</Hint>
      <div id={`${id}-problem`} role="status">
        {(why ?? problem) && <Problem>{why ?? problem}</Problem>}
      </div>
    </>
  );
}
