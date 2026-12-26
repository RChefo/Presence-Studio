import { type ComponentProps, type CSSProperties, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Var } from "@bindings/Var";
import type { VarInfo } from "@bindings/VarInfo";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { zoom } from "@/lib/size";
import { inputClass } from "./input";
import { menuItem } from "./menu";

const TOKEN = /\{([a-z]*)(\|[^{}]*)?\}/g;

/** What a variable shows right now, or an example, or that it is switched off. */
export function useVariables() {
  const variables = useModel((m) => m.variables);
  const values = useModel((m) => m.state.values);
  const allowed = useModel((m) => m.settings.allowed);
  return useMemo(
    () =>
      variables.map((v) => ({
        ...v,
        value: values[v.name],
        off: v.sensitive && !allowed.includes(v.name),
      })),
    [variables, values, allowed],
  );
}
export type LiveVar = VarInfo & { value?: string; off: boolean };
export const variableHint = (v: LiveVar) =>
  v.off ? t.vars.off : v.value ? t.vars.now(v.value) : t.vars.example(v.example);

interface Props extends Omit<ComponentProps<"input">, "value" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  max: number;
  /** Called on focus, so that a variable picker elsewhere knows where to insert. */
  onActive?: (input: HTMLInputElement) => void;
  /** A name inside the field, where there is no room beside it. The length is then only shown near the limit. */
  lead?: string;
}

/**
 * A text field that marks variables and completes them after `{`. The marks are drawn under a
 * normal input with the same text, so the caret, selection and undo stay native.
 */
export function VariableInput({ value, onChange, max, onActive, lead, className, onFocus, onBlur, ...props }: Props) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [scroll, setScroll] = useState(0);
  const [caret, setCaret] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const counted = !lead || value.length > max * 0.75;
  const variables = useVariables();

  const typed = caret === null ? null : /\{([a-z]*)$/i.exec(value.slice(0, caret));
  const found = typed ? variables.filter((v) => v.name.startsWith(typed[1]!.toLowerCase())) : [];
  const open = found.length > 0 && closedAt !== value;
  const choice = Math.min(active, found.length - 1);

  useEffect(() => setActive(0), [typed?.[1]]);

  // The list lies above everything, because the editor scrolls and would cut it off.
  const [place, setPlace] = useState<CSSProperties>();
  useLayoutEffect(() => {
    if (!open) return;
    const put = () => {
      const box = input.current!.getBoundingClientRect();
      const z = zoom();
      const [left, top, bottom, width, height] = [box.left, box.top, box.bottom, box.width, innerHeight].map((n) => n / z) as [number, number, number, number, number];
      const below = height - bottom - 12;
      const up = below < 180 && top > below;
      setPlace({ left, width, maxHeight: Math.min(224, up ? top - 12 : below), ...(up ? { bottom: height - top + 4 } : { top: bottom + 4 }) });
    };
    put();
    addEventListener("scroll", put, true);
    addEventListener("resize", put);
    return () => {
      removeEventListener("scroll", put, true);
      removeEventListener("resize", put);
    };
  }, [open]);

  const read = () => {
    const el = input.current;
    if (!el) return;
    setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : null);
    setScroll(el.scrollLeft);
  };
  const complete = (name: Var) => {
    if (!typed || caret === null) return;
    const from = caret - typed[0].length;
    const rest = value.slice(caret).replace(/^[a-z]*\}/, "");
    onChange(`${value.slice(0, from)}{${name}}${rest}`);
    const to = from + name.length + 2;
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(to, to);
      read();
    });
  };

  return (
    <div className="relative min-w-0 flex-1">
      {lead && (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 start-[9px] z-10 flex items-center text-xs text-ink-3">
          {lead}
        </span>
      )}
      <input
        ref={input}
        data-surface=""
        autoComplete="off"
        spellCheck={false}
        dir="auto"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${choice}` : undefined}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setClosedAt(null);
          requestAnimationFrame(read);
        }}
        onSelect={read}
        onScroll={read}
        onFocus={(e) => {
          onActive?.(e.currentTarget);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setCaret(null);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (!open || e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive((choice + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
          } else if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            complete(found[choice]!.name);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setClosedAt(value);
          }
        }}
        className={cn(inputClass, "text-transparent caret-ink selection:text-glass", counted && "pr-15 rtl:pr-[9px] rtl:pl-15", lead && "pl-19 rtl:pr-19", lead && !counted && "rtl:pl-[9px]", className)}
        {...props}
      />
      <div
        aria-hidden
        data-marks=""
        dir="auto"
        className={cn("pointer-events-none absolute inset-y-0 right-[9px] left-[9px] flex items-center overflow-hidden text-md", counted && "right-15 rtl:right-[9px] rtl:left-15", lead && "left-19 rtl:right-19", lead && !counted && "rtl:left-[9px]")}
      >
        <span className="whitespace-pre" style={{ translate: `${-scroll}px 0` }}>
          <Marked text={value} known={variables} />
        </span>
      </div>
      {counted && (
        <span aria-hidden dir="ltr" className={cn("nums pointer-events-none absolute inset-y-0 end-[9px] flex items-center text-xs text-ink-3", value.length > max && "font-semibold text-bad")}>
          {value.length}/{max}
        </span>
      )}
      {open && place && createPortal(
        <ul id={listId} role="listbox" aria-label={t.vars.title} style={place} data-surface="" className="zoomed fixed z-50 overflow-y-auto rounded-lg bg-glass p-1 shadow-pop">
          {found.map((v, i) => (
            <li
              key={v.name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === choice}
              data-highlighted={i === choice || undefined}
              ref={i === choice ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
              onPointerDown={(e) => {
                e.preventDefault();
                complete(v.name);
              }}
              onPointerMove={() => i !== choice && setActive(i)}
              className={menuItem}
            >
              <span>{`{${v.name}}`}</span>
              <span dir="auto" className="ms-auto truncate ps-4 text-xs text-ink-2">{variableHint(v)}</span>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  );
}

function Marked({ text, known }: { text: string; known: LiveVar[] }) {
  const parts = [];
  let at = 0;
  for (const match of text.matchAll(TOKEN)) {
    const v = known.find((k) => k.name === match[1]);
    parts.push(text.slice(at, match.index));
    parts.push(
      <span
        key={match.index}
        // A shadow instead of padding, so that the text keeps the width it has in the input.
        className={cn("rounded-sm", v ? "bg-ink text-glass shadow-[0_0_0_2px_var(--ink)]" : "text-bad underline decoration-wavy")}
      >
        {match[0]}
      </span>,
    );
    at = match.index + match[0].length;
  }
  parts.push(text.slice(at));
  return parts;
}
