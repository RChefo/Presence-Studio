import type { Activity } from "@bindings/Activity";
import type { StatusDisplay } from "@bindings/StatusDisplay";
import {
  ArrowArcLeftIcon, ArrowArcRightIcon, ArrowLeftIcon, CaretRightIcon, DotsThreeIcon,
  ImageBrokenIcon, ImageIcon, LinkIcon, PlusIcon, SlidersHorizontalIcon, TimerIcon, UsersIcon, XIcon,
} from "@phosphor-icons/react";
import { type RefObject, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Art, drawingOf } from "@/art";
import { useAsset, useOwnName } from "@/discord/app";
import { type Draft, change, discard, redo, undo } from "@/engine/draft";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { announce } from "@/lib/announce";
import { type Picture as Upload, isLocal, uploadedAs, useLocalPicture, usePictures } from "@/lib/pictures";
import { move, useSlide } from "@/lib/motion";
import { focusSoon } from "@/lib/focus";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { Field, Hint, Input, Problem } from "@/ui/input";
import { Menu } from "@/ui/menu";
import { Segmented } from "@/ui/segmented";
import { Select } from "@/ui/select";
import { VariableInput } from "@/ui/variable-input";
import { type Control, Count, Missing, TimerEditor } from "./controls";
import { droppedPicture, type PictureDrop } from "./computer";
import { historyFeedback } from "./feedback";
import { ImageDialog } from "./image-dialog";
import { blocks, controlId, inMore, issueText, problemId } from "./issues";
import { ProfileKeys } from "./keys";
import { liveStatus } from "./live";
import type { DraftPreview } from "./preview";
import { Publish } from "./publish";
import { uploadPictures } from "./uploads";
import { VariablePicker } from "./variables";
import { useWebImage } from "./web-image";

type Pane = "main" | "timer" | "buttons" | "party" | "more";
const slots = ["large", "small"] as const;

function paneFor(field: string): Pane {
  if (field === "buttons" || field.startsWith("buttons.")) return "buttons";
  if (field === "party" || field === "timer") return field;
  if (field === "display" || field.endsWith(".text") || inMore(field)) return "more";
  return "main";
}

function fieldTarget(field: string) {
  const block = document.getElementById(controlId(field));
  if (field === "appId") {
    const fold = block?.closest("details");
    if (fold) fold.open = true;
  }
  const el = block?.querySelector('[role=radio][aria-checked=true]')
    ?? block?.querySelector('input:not([type=hidden]), button') ?? block
    ?? document.getElementById("draft-more");
  el?.scrollIntoView({ block: "nearest" });
  return el;
}

const LIMIT = 128;
type TextField = "name" | "details" | "state";
type Slot = "large" | "small";

export function Desk({ draft, preview, show, onActive }: {
  draft: Draft;
  onActive: (id: string | null) => void;
  preview: DraftPreview | null;
  /** Receives a function that brings a field into view and puts the focus there. */
  show: RefObject<((field: string, item?: PictureDrop) => void) | null>;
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
  const control = (field: string): Control => ({
    id: controlId(field),
    "aria-invalid": bad(field) || undefined,
    "aria-describedby": issues.some((i) => i.field === field) ? problemId(field) : undefined,
  });
  const defaultApp = useModel((m) => m.settings.appId);
  const ownName = useOwnName(a.appId);

  const [pane, setPane] = useState<Pane>("main");
  const sliding = useSlide(["main", "timer", "buttons", "party", "more"].indexOf(pane));
  const [picking, setPicking] = useState<Slot | null>(null);
  const [drop, setDrop] = useState<PictureDrop | null>(null);
  const [pickingOpen, setPickingOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [failed, setFailed] = useState<Partial<Record<Slot, boolean>>>({});
  const wrong = preview?.issues.find(blocks)?.field;
  const state = useModel((m) => m.state);
  const chosen = state.profile === id && liveStatus(state);
  const welcome = !draft.dirty && state.reason.type === "nothing" && !state.rendered && !profile.usedMs;
  const fields = draft.parts.map((p) => t.editor.fields[p as keyof typeof t.editor.fields]).join(", ");
  const dropped = chosen === "live" && state.droppedImages[0];
  const rejected = dropped ? t.studio.droppedImage[dropped] : undefined;
  const pictureFailed = !draft.dirty && !welcome && !chosen && !!(failed.large || failed.small);
  const note = draft.dirty ? t.workshop.unsaved
    : welcome ? t.cutout.welcome
    : state.private ? t.studio.nobody : state.paused ? t.studio.pausedText
    : rejected ? rejected : chosen === "live" ? t.studio.othersSee
    : chosen === "waiting" && state.connection.type === "searching" ? t.cutout.waiting
    : chosen === "sending" ? t.studio.sending
    : chosen === "refused" ? t.studio.refusedHelp : chosen ? t.studio.offline
    : pictureFailed ? t.workshop.replacePicture : t.studio.onlyYou;

  const back = () => {
    setPane("main");
    focusSoon("#open-" + pane);
  };
  const choose = useCallback((slot: Slot, initial: PictureDrop | null = null) => {
    setDrop(initial);
    setPicking(slot);
    setPickingOpen(true);
  }, []);
  const closePictures = () => {
    setPickingOpen(false);
    setDrop(null);
  };
  const slot = picking ?? "large";
  const pick = (src: string) => edit(`${slot}.src`, { [slot]: { ...a[slot], src } });
  const repair = async (upload: Upload) => {
    if (!(await uploadPictures([upload.url], true))) return;
    // The service may have restored the original address. Then the failed image has to load again.
    setRefresh((n) => n + 1);
    announce(t.workshop.pictures.repaired);
  };
  useEffect(() => {
    show.current = (field, item) => {
      setFilling(null);
      setPane(paneFor(field));
      if (item && (field === "large.src" || field === "small.src")) {
        choose(field === "large.src" ? "large" : "small", item);
        return;
      }
      focusSoon(() => fieldTarget(field));
    };
    return () => { show.current = null; onActive(null); };
  }, [show, onActive, choose]);

  // The field that was used last receives picked variables.
  const last = useRef<{ field: TextField | Slot; input: HTMLInputElement } | null>(null);

  const active = (field: TextField | Slot) => (input: HTMLInputElement) => {
    last.current = { field, input };
  };
  const read = (field: TextField | Slot) =>
    field === "large" || field === "small" ? a[field].text : a[field];
  const write = (field: TextField | Slot, value: string) =>
    field === "large" || field === "small"
      ? edit(`${field}.text`, { [field]: { ...a[field], text: value } })
      : edit(field, { [field]: value });
  const insert = (name: string) => {
    const field = last.current?.field ?? "details";
    const input = last.current?.input;
    setPane(field === "large" || field === "small" ? "more" : "main");
    const text = read(field);
    const from = input?.selectionStart ?? text.length;
    const to = input?.selectionEnd ?? text.length;
    write(field, `${text.slice(0, from)}{${name}}${text.slice(to)}`);
    const at = from + name.length + 2;
    requestAnimationFrame(() => {
      const el = document.getElementById(controlId(field === "large" || field === "small" ? `${field}.text` : field));
      if (el instanceof HTMLInputElement) {
        el.focus();
        el.setSelectionRange(at, at);
      }
    });
  };

  const picture = (slot: Slot) => (
    <Picture
      key={slot + refresh}
      slot={slot}
      appId={a.appId || defaultApp}
      src={a[slot].src}
      control={control(`${slot}.src`)}
      onChoose={(initial) => choose(slot, initial)}
      onRepair={(upload) => void repair(upload)}
      onBroken={(broken) => setFailed((f) => (!!f[slot] === broken ? f : { ...f, [slot]: broken }))}
    />
  );
  const tools = [
    { key: "timer", icon: TimerIcon, label: t.editor.timer, value: a.kind === "playing" && a.timer.type === "none" ? t.workshop.defaultTimer : t.editor.timers[a.timer.type] },
    { key: "buttons", icon: LinkIcon, label: t.editor.buttons, value: a.buttons.map((b) => b.label).filter(Boolean).join(", ") || t.cutout.add },
    { key: "party", icon: UsersIcon, label: t.editor.partyMax, value: a.party ? [a.party.size, t.editor.partyOf, a.party.max].join(" ") : t.cutout.add },
    { key: "more", icon: SlidersHorizontalIcon, label: t.editor.more, value: "" },
  ] as const;

  return (
    <section className="cut-desk" aria-label={t.studio.editDraft}
      onFocusCapture={(e) => onActive(e.target.closest("[id^=edit-]")?.id ?? null)}
      onBlurCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onActive(null); }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && pane !== "main" && !e.nativeEvent.isComposing && !e.defaultPrevented &&
            e.currentTarget.contains(e.target as Node) && !(e.target as Element).closest("[aria-expanded=true]")) back();
      }}
    >
      <div className="cut-head">
        {pane === "main" ? <ProfileKeys editing={id} dirty={draft.dirty} /> : (
          <>
            <Button className="cut-back" variant="quiet" onClick={back} title={t.workshop.backTo(profile.name)}>
              <ArrowLeftIcon className="rtl:-scale-x-100" />
              <span className="cut-wide-back">{t.common.back}</span>
              <bdi className="cut-short-back truncate">{t.workshop.backTo(profile.name)}</bdi>
            </Button>
            <span className="cut-breadcrumb">
              <bdi className="truncate">{profile.name}</bdi>
              <CaretRightIcon size={14} className="rtl:-scale-x-100" />
            </span>
            <h2>{tools.find((tool) => tool.key === pane)?.label}</h2>
          </>
        )}
        <p className="cut-note" data-welcome={welcome || undefined} data-dirty={draft.dirty || undefined} data-warning={!draft.dirty && !!dropped || pictureFailed || undefined}
          role="status" title={draft.dirty ? t.studio.unsaved(fields) : note}><bdi>{note}</bdi></p>
        <div className="cut-history">
          <VariablePicker onPick={insert} />
          <IconButton label={t.common.undo} idle={!draft.canUndo} aria-keyshortcuts="Control+Z" data-history="undo" onClick={() => { historyFeedback("undo"); undo(id); }}>
            <ArrowArcLeftIcon className="rtl:-scale-x-100" />
          </IconButton>
          <IconButton label={t.common.redo} idle={!draft.canRedo} aria-keyshortcuts="Control+Y" data-history="redo" onClick={() => { historyFeedback("redo"); redo(id); }}>
            <ArrowArcRightIcon className="rtl:-scale-x-100" />
          </IconButton>
          <Menu
            align="end"
            trigger={<IconButton id="draft-more" label={t.common.more}><DotsThreeIcon weight="bold" /></IconButton>}
            entries={[
              { label: t.studio.discard, disabled: !draft.dirty, onClick: () => discard(id) },
              "line",
              ...slots.filter((slot) => a[slot].src).map((slot) => ({
                label: `${t.common.remove} · ${t.editor[`${slot}Image`]}`,
                onClick: () => edit(`${slot}.src`, { [slot]: { ...a[slot], src: "" } }),
              })),
              { heading: t.studio.previewNote },
            ]}
          />
        </div>
      </div>
      <div ref={sliding} className="cut-scroll" key={pane}>
        {pane === "main" && (
          <div className="cut-main">
            <div className="cut-pictures">
              <div className="cut-pair">{picture("large")}{picture("small")}</div>
              <button tabIndex={-1} className="cut-change" type="button" onClick={() => choose("large")}>
                <ImageIcon size={16} />{t.cutout.picture}
              </button>
              {problem("large.src")}
              {problem("small.src")}
            </div>
            <div className="cut-words">
              <Select
                id={controlId("kind")} invalid={bad("kind")} describedBy={control("kind")["aria-describedby"]}
                label={t.editor.activity}
                value={a.kind}
                onChange={(kind) => edit("kind", { kind })}
                options={(["playing", "listening", "watching", "competing"] as const).map((value) => ({ value, label: t.kind[value] }))}
              />
              {problem("kind")}
              {(["name", "details", "state"] as const).map((field) => (
                <div key={field} className="cut-line" data-line={field}>
                  <VariableInput {...control(field)} aria-label={t.editor[field]}
                    value={a[field]} max={LIMIT} placeholder={field === "name" ? ownName : t.editor[`${field}Placeholder`]}
                    onActive={active(field)} onChange={(v) => write(field, v)}
                  />
                  {problem(field)}
                </div>
              ))}
              <Missing preview={preview} />
            </div>
            <div className="cut-tools">
              {tools.map(({ key, icon: Symbol, label, value }) => (
                <button key={key} id={"open-" + key} type="button" onClick={() => {
                  const field = issues.find((i) => paneFor(i.field) === key)?.field;
                  show.current?.(field ?? (key === "more" ? "display" : key));
                }}>
                  <Symbol size={17} />
                  <span>{label}</span>
                  <bdi className="truncate">{value}</bdi>
                  {issues.some((i) => paneFor(i.field) === key) && <span className="cut-issue" aria-hidden />}
                  <CaretRightIcon size={14} className="rtl:-scale-x-100" />
                </button>
              ))}
            </div>
          </div>
        )}
        {pane === "timer" && (
          <div className="cut-sub">
            <TimerEditor control={control("timer")} timer={a.timer} onChange={(timer) => edit("timer", { timer })} />
            {problem("timer")}
          </div>
        )}
        {pane === "party" && (
          <div className="cut-sub">
            <div className="cut-party">
              <div>
                <h3>{a.party ? t.workshop.party(a.party.size, a.party.max) : t.editor.partyMax}</h3>
                <p>{a.kind === "playing" ? t.workshop.partyHint : t.workshop.partyHidden}</p>
              </div>
              <div className="flex items-center gap-3">
              {a.party ? (
                <>
                  <Count {...control("party")} label={t.editor.partySize} value={a.party.size} onChange={(size) => edit("party", { party: { ...a.party!, size } })} />
                  <span>{t.editor.partyOf}</span>
                  <Count label={t.editor.partyMax} value={a.party.max} aria-invalid={bad("party") || undefined} aria-describedby={control("party")["aria-describedby"]} onChange={(max) => edit("party", { party: { ...a.party!, max } })} />
                  <IconButton
                    label={t.editor.partyRemove}
                    onClick={() => {
                      edit("party", { party: null });
                      focusSoon("#" + controlId("party"));
                    }}
                  >
                    <XIcon />
                  </IconButton>
                </>
              ) : (
                <Button
                  {...control("party")}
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
              </div>
            </div>
            {problem("party")}
          </div>
        )}
        {pane === "buttons" && (
          <div {...control("buttons")} className="cut-sub">
            {a.buttons.map((b, i) => {
              const set = (patch: Partial<typeof b>) =>
                edit(`button${i}`, { buttons: a.buttons.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              const blank = !b.label.trim() && !b.url.trim();
              const label = `buttons.${i}.label`;
              const url = `buttons.${i}.url`;
              return (
                <div key={i} className="grid gap-1" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFilling(null)}>
                  <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_32px] items-center gap-2">
                    <Input
                      {...control(label)}
                      dir="auto"
                      aria-label={t.editor.buttonLabel(i + 1)}
                      placeholder={t.editor.labelPlaceholder}
                      value={b.label}
                      maxLength={32}
                      onChange={(e) => set({ label: e.target.value })}
                    />
                    <Input {...control(url)} dir="ltr" aria-label={t.editor.buttonUrl(i + 1)} placeholder="https://" value={b.url} onChange={(e) => set({ url: e.target.value })} />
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
                  {blank && <Hint>{t.editor.buttonBlank}</Hint>}
                  {problem(label)}
                  {problem(url)}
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
            {problem("buttons")}
          </div>
        )}
        {pane === "more" && (
          <div className="cut-more" id="more-options">
            <div className="grid min-w-0 content-start gap-2">
              <div {...control("display")}>
                <Field label={t.workshop.member} hint={t.editor.displayHint}>
                  <Segmented
                    label={t.workshop.member}
                    value={a.display}
                    onChange={(display: StatusDisplay) => edit("display", { display })}
                    options={(["name", "details", "state"] as const).map((value) => ({ value, label: value === "name" ? t.editor.displays.name : value === "details" ? t.workshop.firstLine : t.workshop.secondLine }))}
                  />
                </Field>
                {problem("display")}
              </div>
            </div>
            <div className="grid min-w-0 content-start gap-2">
              {(["detailsUrl", "stateUrl"] as const).map((field) => (
                <div key={field} className="grid gap-1">
                  <Field label={t.workshop[field]} htmlFor={controlId(field)}>
                    <Input {...control(field)} dir="ltr" placeholder="https://" value={a[field]} onChange={(e) => edit(field, { [field]: e.target.value })} />
                  </Field>
                  {problem(field)}
                </div>
              ))}
            </div>
            {slots.map((slot) => (
              <div key={slot} className="grid min-w-0 content-start gap-2">
                <Field label={slot === "large" ? t.workshop.mainText : t.workshop.badgeText} htmlFor={controlId(`${slot}.text`)}>
                  <VariableInput
                    {...control(`${slot}.text`)}
                    value={a[slot].text}
                    max={LIMIT}
                    onActive={active(slot)}
                    onChange={(v) => write(slot, v)}
                  />
                </Field>
                {problem(`${slot}.text`)}
                <Field label={slot === "large" ? t.workshop.pictureLink : t.workshop.badgeLink} htmlFor={controlId(`${slot}.url`)}>
                  <Input
                    {...control(`${slot}.url`)}
                    dir="ltr" placeholder="https://"
                    value={a[slot].url}
                    onChange={(e) => edit(`${slot}.url`, { [slot]: { ...a[slot], url: e.target.value } })}
                  />
                </Field>
                {problem(`${slot}.url`)}
              </div>
            ))}
            <div className="col-span-full empty:hidden"><Missing preview={preview} /></div>
            <details className="cut-own" open={!!a.appId || bad("appId") || undefined}>
              <summary>{t.workshop.otherApp}</summary>
              <Field label={t.settings.discord.appId} htmlFor={controlId("appId")} hint={t.editor.ownAppHint}>
                <Input {...control("appId")} dir="ltr" inputMode="numeric" placeholder={defaultApp} value={a.appId} onChange={(e) => edit("appId", { appId: e.target.value.trim() })} />
              </Field>
              {problem("appId")}
            </details>
          </div>
        )}
      </div>
      <Publish ready={!!preview} draft={draft} wrong={wrong ?? null} onFix={() => wrong && show.current?.(wrong)} />
      <ImageDialog
        open={pickingOpen}
        initial={drop}
        slot={slot}
        profileId={id}
        title={t.editor[`${slot}Image`]}
        value={a[slot].src}
        companion={slot === "large" ? a.small.src : a.large.src}
        appId={a.appId || defaultApp}
        onClose={closePictures}
        onPick={pick}
      />
    </section>
  );
}

function Picture({ slot, appId, src, control, onChoose, onRepair, onBroken }: {
  appId: string;
  slot: Slot;
  src: string;
  control: Control;
  onChoose: (initial?: PictureDrop) => void;
  onRepair: (upload: Upload) => void;
  onBroken: (broken: boolean) => void;
}) {
  usePictures();
  const [over, setOver] = useState(false);
  const drawing = drawingOf(src);
  const web = src.startsWith("https://") && !drawing;
  const local = useLocalPicture(src);
  const asset = useAsset(appId, web || drawing || !src || isLocal(src) ? null : src);
  const address = web ? src : local ?? asset;
  const image = useWebImage(address);
  const upload = image.broken && uploadedAs(src);
  const report = useEffectEvent(onBroken);
  useEffect(() => report(image.broken), [image.broken]);
  const button = useRef<HTMLButtonElement>(null);
  const previous = useRef(src);
  useLayoutEffect(() => {
    if (previous.current === src || (address && !image.good && !image.broken)) return;
    previous.current = src;
    move(button.current?.firstElementChild, [
      { clipPath: "circle(0% at 65% 65%)" }, { clipPath: "circle(100% at 65% 65%)" },
    ], 210);
  }, [src, address, image.good, image.broken]);
  const label = `${src ? t.editor.replace : t.editor.choose} · ${t.editor[`${slot}Image`]}`;
  return (
    <>
      <button type="button" ref={button} {...control} onClick={() => onChoose()} data-slot={slot}
        data-dragging={over || undefined}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const item = droppedPicture(e.dataTransfer);
          if (item) { e.currentTarget.focus(); onChoose(item); }
        }}
        title={label} aria-label={label} aria-invalid={image.broken || control["aria-invalid"]}
        aria-describedby={[control["aria-describedby"], image.broken && control.id + "-broken"].filter(Boolean).join(" ") || undefined}>
        {drawing ? <Art name={drawing} /> : image.broken ? <ImageBrokenIcon size={24} />
          : address ? <img key={address} {...image.props} className="size-full object-cover" />
          : src ? <span className="line-clamp-2 px-1 text-xs wrap-anywhere">{src}</span>
          : slot === "small" ? <PlusIcon size={20} /> : <ImageIcon size={30} />}
      </button>
      {image.broken && (
        <span className="cut-image-error" data-for={slot} id={control.id + "-broken"} role="alert" title={t.editor.imageBroken}>
          {slot === "large" ? t.workshop.broken : t.workshop.badgeBroken}
        </span>
      )}
      {upload && (
        <button type="button" className="cut-repair" aria-describedby={control.id + "-broken"} onClick={() => onRepair(upload)}>
          {t.workshop.pictures.again}
        </button>
      )}
    </>
  );
}
