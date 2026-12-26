import type { Activity } from "@bindings/Activity";
import type { StatusDisplay } from "@bindings/StatusDisplay";
import type { Timer } from "@bindings/Timer";
import { CaretDownIcon, ImageBrokenIcon, ImageIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Art, drawingOf } from "@/art";
import { type Draft, change } from "@/engine/draft";
import { go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon } from "@/lib/focus";
import { minuteToText, textToMinute } from "@/lib/time";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { Field, Hint, Input, Problem } from "@/ui/input";
import { Segmented } from "@/ui/segmented";
import { Select } from "@/ui/select";
import { VariableInput, useVariables } from "@/ui/variable-input";
import { ImageDialog } from "./image-dialog";
import { controlId, inMore, issueText, problemId } from "./issues";
import type { DraftPreview } from "./preview";
import { VariablePicker } from "./variables";
import { useWebImage } from "./web-image";

const LIMIT = 128;
type TextField = "name" | "details" | "state";
type Slot = "large" | "small";

export function Editor({ draft, preview, show }: {
  draft: Draft;
  preview: DraftPreview | null;
  /** Receives a function that brings a field into view and puts the focus there. */
  show: RefObject<((field: string) => void) | null>;
}) {
  const { activity: a, profile } = draft;
  const id = profile.id;
  const edit = (field: string, patch: Partial<Activity>) => change(id, field, patch);
  /** The button that was just added. What is still missing is only pointed out when the user goes on. */
  const [filling, setFilling] = useState<number | null>(null);
  const issues = (preview?.issues ?? []).filter((i) => !(i.code.startsWith("missing") && i.field.startsWith(`buttons.${filling}.`)));
  const problem = (field: string) => {
    const issue = issues.find((i) => i.field === field);
    return issue && <Problem id={problemId(field)}>{issueText(issue)}</Problem>;
  };
  const bad = (field: string) => issues.some((i) => i.field === field && i.severity === "error");
  /** What every control of a field needs. */
  const control = (field: string) => ({
    id: controlId(field),
    "aria-invalid": bad(field) || undefined,
    "aria-describedby": issues.some((i) => i.field === field) ? problemId(field) : undefined,
  });
  const defaultApp = useModel((m) => m.settings.appId);
  const extras = !!(a.appId || a.detailsUrl || a.stateUrl || a.large.url || a.small.url || a.display !== "name");
  const [more, setMore] = useState(extras);
  const extra = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState<Slot | null>(null);
  const [pickingOpen, setPickingOpen] = useState(false);
  useEffect(() => {
    show.current = (field) => {
      if (inMore(field)) setMore(true);
      focusSoon(() => {
        const el = document.getElementById(controlId(field));
        el?.scrollIntoView({ block: "center" });
        return el;
      });
    };
    return () => void (show.current = null);
  }, [show]);

  // The field that was used last receives picked variables.
  const last = useRef<{ field: string; input: HTMLInputElement } | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const active = (field: string) => (input: HTMLInputElement) => {
    last.current = { field, input };
    setTarget(field);
  };
  const read = (field: string) =>
    field === "large" || field === "small" ? a[field].text : a[field as TextField];
  const write = (field: string, value: string) =>
    field === "large" || field === "small"
      ? edit(`${field}.text`, { [field]: { ...a[field], text: value } })
      : edit(field, { [field]: value });
  const insert = (name: string) => {
    const field = target ?? "details";
    const input = last.current?.field === field ? last.current.input : null;
    const text = read(field);
    const from = input?.selectionStart ?? text.length;
    const to = input?.selectionEnd ?? text.length;
    write(field, `${text.slice(0, from)}{${name}}${text.slice(to)}`);
    const at = from + name.length + 2;
    requestAnimationFrame(() => {
      const el = input ?? document.getElementById(controlId(field === "large" || field === "small" ? `${field}.text` : field));
      if (el instanceof HTMLInputElement) {
        el.focus();
        el.setSelectionRange(at, at);
      }
    });
  };

  const text = (field: TextField) => (
    <Row label={t.editor[field]} htmlFor={controlId(field)} below={problem(field)}>
      <VariableInput
        {...control(field)}
        value={a[field]}
        max={LIMIT}
        placeholder={t.editor[`${field}Placeholder`]}
        onActive={active(field)}
        onChange={(v) => write(field, v)}
      />
    </Row>
  );

  return (
    <section aria-label={t.studio.editDraft} className="min-h-0 overflow-y-auto bg-panel flow:overflow-visible">
      <div className={cn(COLUMNS, "stage gap-y-4 px-4 pt-3.5 pb-4")}>
        <Column>
          <Title>{t.editor.activity}</Title>
          <Segmented
            label={t.editor.activity}
            value={a.kind}
            onChange={(kind) => edit("kind", { kind })}
            options={(["playing", "listening", "watching", "competing"] as const).map((value) => ({ value, label: t.kind[value] }))}
          />
          {text("name")}
          {text("details")}
          {text("state")}
          <Row label={t.editor.party} below={problem("party")}>
            {a.party ? (
              <>
                <Count {...control("party")} label={t.editor.partySize} value={a.party.size} onChange={(size) => edit("party", { party: { ...a.party!, size } })} />
                <span>{t.editor.partyOf}</span>
                <Count label={t.editor.partyMax} value={a.party.max} aria-invalid={bad("party") || undefined} onChange={(max) => edit("party", { party: { ...a.party!, max } })} />
                <IconButton
                  label={t.editor.partyRemove}
                  onClick={() => {
                    edit("party", { party: null });
                    focusSoon("#add-party");
                  }}
                >
                  <XIcon />
                </IconButton>
              </>
            ) : (
              <Button
                id="add-party"
                variant="quiet"
                className="-ms-2"
                onClick={() => {
                  edit("party", { party: { size: 1, max: 4 } });
                  focusSoon(`#${controlId("party")}`);
                }}
              >
                <PlusIcon />
                {t.editor.partyAdd}
              </Button>
            )}
            <VariablePicker onPick={insert} />
          </Row>
          <Missing preview={preview} />
        </Column>

        <Column>
          {(["large", "small"] as const).map((slot) => (
            <div key={slot} className="grid gap-2">
              <Title>{t.editor[`${slot}Image`]}</Title>
              <ImageSlot
                control={control(`${slot}.src`)}
                slot={slot}
                src={a[slot].src}
                onChoose={() => {
                  setPicking(slot);
                  setPickingOpen(true);
                }}
                onRemove={() => {
                  edit(`${slot}.src`, { [slot]: { ...a[slot], src: "" } });
                  focusSoon(`#${controlId(`${slot}.src`)}`);
                }}
              >
                <VariableInput
                  {...control(`${slot}.text`)}
                  aria-label={`${t.editor[`${slot}Image`]}: ${t.editor.hoverText}`}
                  lead={t.editor.hoverText}
                  value={a[slot].text}
                  max={LIMIT}
                  onActive={active(slot)}
                  onChange={(v) => write(slot, v)}
                />
              </ImageSlot>
              {problem(`${slot}.src`) ?? problem(`${slot}.text`)}
            </div>
          ))}
          <Button
            variant="quiet"
            className="mt-1 -ms-2 justify-self-start"
            aria-expanded={more}
            aria-controls={more ? "more-options" : undefined}
            onClick={() => {
              setMore(!more);
              if (!more) requestAnimationFrame(() => extra.current?.scrollIntoView({ block: "nearest" }));
            }}
          >
            <CaretDownIcon weight="bold" className={cn("transition-transform", more && "rotate-180")} />
            {more ? t.editor.less : t.editor.more}
          </Button>
        </Column>

        <Column>
          <Title>{t.editor.timer}</Title>
          <TimerEditor control={control("timer")} timer={a.timer} onChange={(timer) => edit("timer", { timer })} />
          {problem("timer")}
          <Title className="mt-1.5">{t.editor.buttons}</Title>
          {a.buttons.map((b, i) => {
            const set = (patch: Partial<typeof b>) =>
              edit(`button${i}`, { buttons: a.buttons.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            const blank = !b.label.trim() && !b.url.trim();
            const [label, url] = [`buttons.${i}.label`, `buttons.${i}.url`];
            return (
              <div key={i} className="grid gap-1" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFilling(null)}>
                <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_28px] items-center gap-2">
                  <Input
                    {...control(label)}
                    dir="auto"
                    aria-label={t.editor.buttonLabel(i + 1)}
                    placeholder={t.editor.labelPlaceholder}
                    value={b.label}
                    maxLength={32}
                    onChange={(e) => set({ label: e.target.value })}
                  />
                  <Input {...control(url)} aria-label={t.editor.buttonUrl(i + 1)} placeholder="https://" value={b.url} onChange={(e) => set({ url: e.target.value })} />
                  <IconButton
                    label={`${t.common.remove}: ${t.editor.buttonLabel(i + 1)}`}
                    onClick={() => {
                      const left = a.buttons.filter((_, j) => j !== i);
                      edit("buttons", { buttons: left });
                      focusSoon(left.length ? `#${controlId(`buttons.${Math.min(i, left.length - 1)}.label`)}` : "#add-button");
                    }}
                  >
                    <XIcon />
                  </IconButton>
                </div>
                {blank ? <Hint>{t.editor.buttonBlank}</Hint> : (problem(label) ?? problem(url))}
              </div>
            );
          })}
          {a.buttons.length < 2 && (
            <Button
              id="add-button"
              variant="quiet"
              className="-ms-2 justify-self-start"
              onClick={() => {
                edit("buttons", { buttons: [...a.buttons, { label: "", url: "" }] });
                setFilling(a.buttons.length);
                focusSoon(`#${controlId(`buttons.${a.buttons.length}.label`)}`);
              }}
            >
              <PlusIcon />
              {t.editor.addButton}
            </Button>
          )}
          {a.buttons.length > 0 && <Hint>{t.editor.buttonsHidden}</Hint>}
        </Column>
      </div>

      {more && (
        <div id="more-options" ref={extra} className="stage px-4 pb-4">
          <div className={cn(COLUMNS, "gap-y-3 border-t border-rule pt-4")}>
            <Column>
              <Field label={t.editor.display} hint={t.editor.displayHint}>
                <Segmented
                  label={t.editor.display}
                  value={a.display}
                  onChange={(display: StatusDisplay) => edit("display", { display })}
                  options={(["name", "details", "state"] as const).map((value) => ({ value, label: t.editor.displays[value] }))}
                />
              </Field>
              <Field label={t.editor.ownApp} htmlFor={controlId("appId")} hint={t.editor.ownAppHint}>
                <Input {...control("appId")} inputMode="numeric" placeholder={defaultApp} value={a.appId} onChange={(e) => edit("appId", { appId: e.target.value.trim() })} />
              </Field>
              {problem("appId")}
            </Column>
            <Column>
              {(["detailsUrl", "stateUrl"] as const).map((field) => (
                <div key={field} className="grid gap-1">
                  <Field label={t.editor[field]} htmlFor={controlId(field)}>
                    <Input {...control(field)} placeholder="https://" value={a[field]} onChange={(e) => edit(field, { [field]: e.target.value })} />
                  </Field>
                  {problem(field)}
                </div>
              ))}
            </Column>
            <Column>
              {(["large", "small"] as const).map((slot) => (
                <div key={slot} className="grid gap-1">
                  <Field label={t.editor[`${slot}Url`]} htmlFor={controlId(`${slot}.url`)}>
                    <Input
                      {...control(`${slot}.url`)}
                      placeholder="https://"
                      value={a[slot].url}
                      onChange={(e) => edit(`${slot}.url`, { [slot]: { ...a[slot], url: e.target.value } })}
                    />
                  </Field>
                  {problem(`${slot}.url`)}
                </div>
              ))}
            </Column>
          </div>
        </div>
      )}
      <ImageDialog
        open={pickingOpen}
        title={picking ? t.editor[`${picking}Image`] : ""}
        value={picking ? a[picking].src : ""}
        appId={a.appId || defaultApp}
        onClose={() => setPickingOpen(false)}
        onPick={(src) => picking && edit(`${picking}.src`, { [picking]: { ...a[picking], src } })}
      />
    </section>
  );
}

/** Three columns, two, or one below the other. */
const COLUMNS =
  "grid grid-cols-[minmax(0,1.16fr)_minmax(0,1fr)_minmax(0,1.06fr)] gap-x-7 narrow:grid-cols-2 narrow:gap-x-5 tight:grid-cols-1";

/** Identifier and state of a control, and the message that belongs to it. */
interface Control {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

const Column = ({ children }: { children: ReactNode }) => <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2">{children}</div>;
const Title = ({ children, className }: { children: ReactNode; className?: string }) => (
  <h2 className={cn("text-sm font-medium text-ink-2", className)}>{children}</h2>
);

function Row({ label, htmlFor, children, below }: { label: string; htmlFor?: string; children: ReactNode; below?: ReactNode }) {
  const Label = htmlFor ? "label" : "span";
  return (
    <div className="grid grid-cols-[58px_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
      <Label htmlFor={htmlFor} className="text-sm font-medium text-ink-2">
        {label}
      </Label>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
      {below && <div className="col-start-2">{below}</div>}
    </div>
  );
}

function Count({ label, value, onChange, ...control }: Partial<Control> & { label: string; value: number; onChange: (n: number) => void }) {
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
        onChange(Math.max(1, value + step));
      }}
    />
  );
}

function ImageSlot({ control, slot, src, onChoose, onRemove, children }: {
  control: Control;
  slot: Slot;
  src: string;
  onChoose: () => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const drawing = drawingOf(src);
  const web = src.startsWith("https://");
  const image = useWebImage(web && !drawing ? src : null);
  const name = t.editor[`${slot}Image`];
  return (
    <div className="grid gap-1.5">
      <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-2">
        <button type="button" tabIndex={-1} aria-hidden onClick={onChoose} className="row-span-2 grid size-16 place-items-center overflow-hidden bg-well text-ink-2 hover:text-ink">
          {drawing ? (
            <Art name={drawing} />
          ) : image.broken ? (
            <ImageBrokenIcon className="size-6 text-bad" />
          ) : web ? (
            <img key={src} {...image.props} className="size-full object-cover" />
          ) : src ? (
            <span className="line-clamp-3 px-1 text-center text-xs wrap-anywhere">{src}</span>
          ) : (
            <ImageIcon className="size-6" />
          )}
        </button>
        <div className="flex gap-2">
          <Button {...control} aria-label={`${src ? t.editor.replace : t.editor.choose}: ${name}`} onClick={onChoose}>
            {src ? t.editor.replace : t.editor.choose}
          </Button>
          {src && (
            <Button variant="quiet" aria-label={`${t.common.remove}: ${name}`} onClick={onRemove}>
              {t.common.remove}
            </Button>
          )}
        </div>
        {children}
      </div>
      {image.broken && <Problem>{t.editor.imageBroken}</Problem>}
    </div>
  );
}

const MORE_TIMERS = ["clock", "until", "playback", "custom"] as const;

function TimerEditor({ control, timer, onChange }: { control: Control; timer: Timer; onChange: (timer: Timer) => void }) {
  const other = (MORE_TIMERS as readonly string[]).includes(timer.type);
  const start = (type: Timer["type"]) => {
    if (type === "countdown") onChange({ type, minutes: 25 });
    else if (type === "until") onChange({ type, minute: 18 * 60 });
    else if (type === "custom") onChange({ type, start: Date.now(), end: null });
    else onChange({ type });
  };
  const hints = t.editor.timerHint;
  return (
    <>
      <Segmented
        label={t.editor.timer}
        value={other ? "other" : timer.type}
        onChange={(v) => start(v === "other" ? "clock" : (v as Timer["type"]))}
        options={(["none", "elapsed", "countdown", "other"] as const).map((value) => ({ value, label: t.editor.timers[value] }))}
      />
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
        <div className="flex items-center gap-2">
          <Count {...control} label={t.editor.countdownFor} value={timer.minutes} onChange={(minutes) => onChange({ type: "countdown", minutes })} />
          <span className="text-sm text-ink-2">{t.editor.countdownFor}</span>
        </div>
      )}
      {timer.type in hints && <Hint>{hints[timer.type as keyof typeof hints]}</Hint>}
    </>
  );
}
function toLocal(ms: number) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** Says why a variable stays empty, and what to do about it. */
function Missing({ preview }: { preview: DraftPreview | null }) {
  const variables = useVariables();
  const hidden = useModel((m) => m.state.private);
  const missing = preview?.missing ?? [];
  if (!missing.length) return null;
  const off = missing.filter((m) => variables.find((v) => v.name === m)?.off);
  const names = (list: string[]) => list.map((m) => `{${m}}`).join(", ");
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
