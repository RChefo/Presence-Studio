import { useEffect, useState } from "react";
import { Input } from "./input";

/** A whole number with its unit. An impossible value goes back to the last good one. */
export function NumberInput({ value, onChange, min = 0, max, unit, label, disabled }: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max: number;
  unit: string;
  label: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = (n: number) => {
    const next = Number.isNaN(n) ? value : Math.max(min, Math.min(max, n));
    setText(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <span className="flex items-center gap-2">
      <Input
        inputMode="numeric"
        role="spinbutton"
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-label={`${label} (${unit})`}
        disabled={disabled}
        className="nums w-14 text-center"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 5))}
        onBlur={() => commit(text === "" ? Number.NaN : Number(text))}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(text === "" ? Number.NaN : Number(text));
          const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
          if (step) {
            e.preventDefault();
            commit(Number(text) + step);
          }
        }}
      />
      <span className="text-sm text-ink-2">{unit}</span>
    </span>
  );
}
