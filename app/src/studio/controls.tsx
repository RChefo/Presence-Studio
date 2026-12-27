import { ClockCountdownIcon, ClockIcon, MinusCircleIcon, TimerIcon } from "@phosphor-icons/react";
import type { Timer } from "@bindings/Timer";
import { go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { minuteToText, textToMinute } from "@/lib/time";
import { Button } from "@/ui/button";
import { Hint, Input } from "@/ui/input";
import { Segmented } from "@/ui/segmented";
import { Select } from "@/ui/select";
import { useVariables } from "@/ui/variable-input";
import type { DraftPreview } from "./preview";

/** Identifier and state of a control, and the message that belongs to it. */
export interface Control {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

export function Count({ label, value, onChange, ...control }: Partial<Control> & { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <Input
      {...control}
      aria-label={label}
      inputMode="numeric"
      className="nums w-11 px-0 text-center"
      value={value || ""}
      onChange={(e) => onChange(Math.min(9999, Number(e.target.value.replace(/\D/g, ""))))}
      onKeyDown={(e) => {
        const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        onChange(Math.min(9999, Math.max(1, value + step)));
      }}
    />
  );
}

const MORE_TIMERS = ["clock", "until", "playback", "custom"] as const;

export function TimerEditor({ control, timer, onChange }: { control: Control; timer: Timer; onChange: (timer: Timer) => void }) {
  const other = (MORE_TIMERS as readonly string[]).includes(timer.type);
  const start = (type: Timer["type"]) => {
    if (type === "countdown") onChange({ type, minutes: 25 });
    else if (type === "until") onChange({ type, minute: 18 * 60 });
    else if (type === "custom") onChange({ type, start: Date.now(), end: null });
    else onChange({ type });
  };
  const hints = t.editor.timerHint;
  return (
    <div className="cut-timer" {...(["until", "countdown", "custom"].includes(timer.type) ? {} : control)}>
      <Segmented
        className="timer-choices"
        label={t.editor.timer}
        value={other ? "other" : timer.type}
        onChange={(v) => start(v === "other" ? "clock" : (v as Timer["type"]))}
        options={(["none", "elapsed", "countdown", "other"] as const).map((value) => {
          const Symbol = { none: MinusCircleIcon, elapsed: TimerIcon, countdown: ClockCountdownIcon, other: ClockIcon }[value];
          return { value, label: <span><Symbol size={21} />{t.editor.timers[value]}</span> };
        })}
      />
      {timer.type === "none" && <p>{t.workshop.timerOff}</p>}
      {timer.type === "elapsed" && <p>{t.workshop.elapsed}</p>}
      {other && (
        <div className="flex flex-wrap items-center gap-2">
          <Select label={t.editor.timer} value={timer.type} onChange={start} options={MORE_TIMERS.map((value) => ({ value, label: t.editor.timers[value] }))} />
          {timer.type === "until" && (
            <Input
              {...control}
              type="time"
              aria-label={t.editor.untilTime}
              className="nums w-28"
              value={minuteToText(timer.minute)}
              onChange={(e) => {
                const minute = textToMinute(e.target.value);
                if (minute !== null) onChange({ type: "until", minute });
              }}
            />
          )}
          {timer.type === "custom" && (
            <Input
              {...control}
              type="datetime-local"
              aria-label={t.editor.startsAt}
              className="nums w-52"
              value={timer.start ? toLocal(timer.start) : ""}
              onChange={(e) => onChange({ type: "custom", start: e.target.value ? new Date(e.target.value).getTime() : null, end: null })}
            />
          )}
        </div>
      )}
      {timer.type === "countdown" && (
        <div className="timer-minutes flex flex-wrap items-center gap-2 text-body">
          <span>{t.workshop.countdown}</span>
          <Count {...control} label={t.editor.countdownFor} value={timer.minutes} onChange={(minutes) => onChange({ type: "countdown", minutes })} />
          <span>{t.workshop.minuteUnit(timer.minutes)}</span>
        </div>
      )}
      {timer.type in hints && <Hint>{hints[timer.type as keyof typeof hints]}</Hint>}
    </div>
  );
}
function toLocal(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** Says why a variable stays empty, and what to do about it. */
export function Missing({ preview }: { preview: DraftPreview | null }) {
  const variables = useVariables();
  const hidden = useModel((m) => m.state.private);
  const missing = preview?.missing ?? [];
  if (!missing.length) return null;
  const off = missing.filter((m) => variables.find((v) => v.name === m)?.off);
  const names = (list: typeof missing) => list.map((m) => t.vars.names[m]).join(", ");
  return (
    <div className="flex items-start gap-2 text-xs text-ink-2">
      <p className="me-auto">
        {off.length ? t.editor.notAllowed(names(off)) : (hidden ? t.editor.noValuePrivate : t.editor.noValue)(names(missing))}
      </p>
      {off.length > 0 && (
        <Button variant="quiet" className="-my-1.5" onClick={() => go("settings", "privacy")}>
          {t.nav.settings}
        </Button>
      )}
    </div>
  );
}
