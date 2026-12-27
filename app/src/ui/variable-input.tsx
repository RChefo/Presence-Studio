import { type ComponentProps, type CSSProperties, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Var } from "@bindings/Var";
import type { VarInfo } from "@bindings/VarInfo";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { type LivePart, livePrefix, splitLiveText } from "@/lib/live-text";
import { zoom } from "@/lib/size";
import { inputClass } from "./input";
import { menuItem } from "./menu";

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

function explain(part: LivePart, info: LiveVar | undefined, fallback: string | undefined, hidden: boolean) {
  const s = t.vars;
  const label = s.names[part.name];
  // The clock always has an answer.
  if (part.name === "time" || part.name === "date" || part.name === "weekday") return s.fromClock(label);
  const source = !info || info.off ? s.switchedOff(label)
    : hidden && info.source !== "builtin" ? s.privateValue(label)
    : part.name === "elapsed" || part.name === "remaining" ? s.fromTimer(label)
    : s.origin[info.source](label);
  const other = part.fallback ?? fallback;
  return source + " " + (other === undefined ? s.skipLine : other.trim() ? s.useInstead(other) : s.skipValue);
}

interface Props extends Omit<ComponentProps<"input">, "value" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  max: number;
  /** Called on focus, so that a variable picker elsewhere knows where to insert. */
  onActive?: (input: HTMLInputElement) => void;
  /** A name inside the field, where there is no room beside it. The length is then only shown near the limit. */
  lead?: string;
}

/** The paper labels are visible only at rest. Focus always reveals the native editable input. */
export function VariableInput({ value, onChange, max, onActive, lead, className, onFocus, onBlur, ...props }: Props) {
  const listId = useId();
  const helpId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const counted = value.length > max * 0.75;
  const variables = useVariables();
  const fallbacks = useModel((m) => m.settings.fallbacks);
  const hidden = useModel((m) => m.state.private);
  const parts = useMemo(() => splitLiveText(value), [value]);
  const tokens = useMemo(() => parts.filter((part): part is LivePart => typeof part !== "string"), [parts]);
  const marked = tokens.length > 0 || value.includes("{{") || value.includes("}}");
  // At a boundary prefer the token to the right. In ordinary text explain the closest preceding value.
  const part = caret === null ? tokens[0] : tokens.findLast((p) => p.start <= caret) ?? tokens[0];
  const help = part && explain(part, variables.find((v) => v.name === part.name), fallbacks[part.name], hidden);
  const typed = caret === null ? null : livePrefix(value, caret);
  const found = typed === null ? [] : variables.filter((v) => v.name.startsWith(typed.toLowerCase()));
  const open = found.length > 0 && closedAt !== value;
  const choice = Math.min(active, found.length - 1);

  useEffect(() => setActive(0), [typed]);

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
    if (!el || el !== document.activeElement) return;
    setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : null);
  };
  const complete = (name: Var) => {
    if (typed === null || caret === null) return;
    const from = caret - typed.length - 1;
    const rest = value.slice(caret);
    onChange(`${value.slice(0, from)}{${name}}${rest}`);
    const to = from + name.length + 2;
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(to, to);
      read();
    });
  };

  return (
    <>
      <div className="live-field relative min-w-0 flex-1" data-readable={marked || undefined}
        data-counted={counted || undefined} data-lead={lead ? true : undefined}>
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
            read();
          }}
          onSelect={read}
          onFocus={(e) => {
            read();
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
          className={cn(inputClass, "px-2", className)}
          {...props}
          aria-describedby={[props["aria-describedby"], help && helpId].filter(Boolean).join(" ") || undefined}
        />
        {marked && (
          <div aria-hidden data-marks="" dir="auto" className="pointer-events-none absolute inset-y-0 flex items-center overflow-hidden text-md">
            <span className="truncate">
              {parts.map((p) => typeof p === "string" ? p : (
                <bdi key={p.start} className="live-paper">{t.vars.names[p.name]}</bdi>
              ))}
            </span>
          </div>
        )}
        {counted && (
          <span aria-hidden className={cn("nums pointer-events-none absolute inset-y-0 end-[9px] flex items-center text-xs text-ink-3", value.length > max && "font-semibold text-bad")}>
            <bdi dir="ltr">{value.length}/{max}</bdi>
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
                <bdi className="min-w-0 truncate font-semibold">{t.vars.names[v.name]}</bdi>
                <span dir="ltr" className="ms-auto shrink-0 text-xs text-ink-2">{`{${v.name}}`}</span>
              </li>
            ))}
          </ul>,
          document.body,
        )}
      </div>
      <span id={helpId} className="live-explain" title={help}><bdi>{help}</bdi></span>
    </>
  );
}
