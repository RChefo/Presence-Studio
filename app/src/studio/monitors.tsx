import {
  ArrowArcLeftIcon, ArrowRightIcon, CaretDownIcon, CheckIcon, ClockIcon, DotsThreeIcon, EyeSlashIcon, type Icon, PauseIcon, PlayIcon, PlugsIcon, WarningIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { type Draft, currentDraft, discard, redo, undo } from "@/engine/draft";
import { call, changeSettings, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon } from "@/lib/focus";
import { reasonText } from "@/lib/reason";
import { duration } from "@/lib/time";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { type Entry, Menu } from "@/ui/menu";
import { attempt } from "@/ui/toast";
import { goLive, saveDraft } from "./actions";
import { CompactCard, PresenceCard } from "./card";
import { ConnectionAction } from "./connection";
import { fieldName } from "./issues";
import { type LiveStatus, automatic, holdText, holds, liveStatus } from "./live";
import type { DraftPreview } from "./preview";

function Monitor({ label, word, name, who, live, theme, children, under }: {
  label: string;
  word: string;
  name?: string;
  who: string;
  live?: boolean;
  theme?: string;
  children: ReactNode;
  under: ReactNode;
}) {
  return (
    <section aria-label={label} className="grid min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[30px_auto_auto] low:grid-rows-[26px_auto_auto]">
      <div
        className={cn(
          "wide flex items-center gap-2 rounded-t-md px-3 text-sm font-bold whitespace-nowrap transition-colors duration-200",
          live ? "bg-live text-live-ink" : "bg-key",
        )}
      >
        <b className="font-extrabold">{word}</b>
        <span className="flex min-w-0">
          <span dir="auto" className="truncate font-medium font-stretch-normal">
            {name}
          </span>
        </span>
        <span className="ms-auto text-xs font-medium">{who}</span>
      </div>
      <div
        data-theme={theme}
        data-surface=""
        className={cn(
          "flex h-[262px] flex-col overflow-hidden border-3 border-t-0 bg-glass px-[18px] pt-3.5 transition-colors duration-200 short:h-[210px] short:pt-2 low:h-[142px] flow:h-auto flow:min-h-[142px]",
          live ? "border-live" : "border-key",
        )}
      >
        {children}
      </div>
      <div className="flex min-h-10 items-center gap-2 pt-2 text-sm low:min-h-8 low:pt-1.5 tight:flex-wrap">{under}</div>
    </section>
  );
}

const THEME = "preview-theme";

export function DraftMonitor({ draft, preview }: { draft: Draft; preview: DraftPreview | null }) {
  const { profile } = draft;
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME) ?? undefined);
  const shown = theme ?? document.documentElement.dataset.theme;
  const other = shown === "light" ? "dark" : "light";
  const fields = draft.parts.map((p) => t.editor.fields[p as keyof typeof t.editor.fields]).join(", ");
  return (
    <Monitor
      label={t.studio.draft}
      word={t.studio.draft}
      name={profile.name}
      who={t.studio.onlyYou}
      theme={theme}
      under={
        <>
          <p className="me-auto min-w-0 truncate" title={draft.dirty ? t.studio.unsaved(fields) : undefined}>
            {draft.dirty ? t.studio.unsaved(fields) : t.studio.saved}
          </p>
          {draft.canUndo && (
            <Button
              variant="quiet"
              onClick={() => {
                undo(profile.id);
                // The button goes with the last step. Redo is in the menu beside it.
                if (!currentDraft()?.canUndo) focusSoon("#draft-more");
              }}
              aria-keyshortcuts="Control+Z"
            >
              {t.common.undo}
            </Button>
          )}
          <Button idle={!draft.dirty} onClick={() => saveDraft(profile.id)} aria-keyshortcuts="Control+S">
            {t.studio.saveProfile}
          </Button>
          <Menu
            align="end"
            trigger={
              <IconButton id="draft-more" label={t.common.more}>
                <DotsThreeIcon weight="bold" />
              </IconButton>
            }
            entries={[
              { label: t.common.redo, keys: "Ctrl Y", disabled: !draft.canRedo, onClick: () => redo(profile.id) },
              { label: t.studio.discard, disabled: !draft.dirty, onClick: () => discard(profile.id) },
              "line",
              {
                label: t.studio.showOn[other],
                onClick: () => {
                  localStorage.setItem(THEME, other);
                  setTheme(other);
                },
              },
              "line",
              { heading: t.studio.previewNote },
            ]}
          />
        </>
      }
    >
      {preview && (
        <>
          <PresenceCard activity={preview.rendered} frozenAt={preview.frozenAt} />
          <CompactCard activity={preview.rendered} />
        </>
      )}
    </Monitor>
  );
}

export function LiveMonitor() {
  const state = useModel((m) => m.state);
  const library = useModel((m) => m.library);
  const settings = useModel((m) => m.settings);
  const knownApps = useModel((m) => m.knownApps);
  const reason = reasonText({ state, library, settings, knownApps });
  const auto = automatic({ library, settings });
  const connected = state.connection.type === "connected";
  const status = liveStatus(state);
  const live = status === "live";
  const s = t.studio;

  const word = state.private ? s.private : state.paused ? t.reason.paused : s.live;
  const who = status ? { live: s.othersSee, sending: s.sending, refused: s.refused, waiting: s.offline, notConnected: s.offline }[status] : s.nobody;
  /** Why nothing is shown, and how that ends. */
  const why: Partial<Record<typeof state.reason.type, string>> = { privacy: s.privateText, paused: s.pausedText, idle: s.awayText, locked: s.awayText, rule: s.ruleText };
  const empty = why[state.reason.type] ?? (connected ? s.emptyText : t.connection.help[state.connection.type]);
  const profile = library.profiles.find((p) => p.id === state.profile);
  const warned = !connected || status === "refused" || !!state.droppedImages[0];
  const until = (label: string, run: (minutes: number | null) => void): Entry => ({
    label,
    items: [30, 60, 120, 480].map((m) => ({ label: duration(m), onClick: () => run(m) })),
  });
  const pause = (minutes: number | null) => attempt(() => call("pause", { minutes }));
  const hide = (on: boolean, minutes: number | null = null) => attempt(() => call("setPrivate", { on, minutes }));

  return (
    <Monitor
      label={s.live}
      word={word}
      name={state.rendered ? profile?.name : undefined}
      who={who}
      live={live}
      under={
        <>
          <p dir="auto" className="me-auto min-w-0 truncate narrow:line-clamp-2 narrow:leading-[1.2] narrow:whitespace-normal" title={reason}>
            {reason}
          </p>
          {state.holding && auto && (
            <IconButton label={s.automationsResume} onClick={() => attempt(() => call("resumeAutomations"))} className="narrow:hidden tight:grid">
              <ArrowArcLeftIcon />
            </IconButton>
          )}
          <Button onClick={() => (state.paused ? attempt(() => call("resume")) : pause(null))}>
            {state.paused ? <PlayIcon weight="fill" /> : <PauseIcon weight="fill" />}
            {state.paused ? s.resume : s.pause}
          </Button>
          <Button aria-pressed={state.private} onClick={() => hide(!state.private)}>
            <EyeSlashIcon />
            {s.private}
          </Button>
          <Menu
            align="end"
            trigger={
              <IconButton label={t.common.more}>
                <DotsThreeIcon weight="bold" />
              </IconButton>
            }
            entries={[
              until(s.pauseFor, pause),
              until(s.privateFor, (m) => hide(true, m)),
              "line",
              { label: s.clear, disabled: !state.rendered, onClick: () => attempt(() => call("clear")) },
              { label: s.automationsResume, disabled: !state.holding, onClick: () => attempt(() => call("resumeAutomations")) },
            ]}
          />
        </>
      }
    >
      {state.rendered ? (
        <>
          <div className={cn("[&_[role=img]]:transition-opacity [&_[role=img]]:duration-200", warned ? "min-h-0 overflow-hidden" : "shrink-0", !live && "[&_[role=img]]:opacity-50 [&_p]:text-ink-2")}>
            <PresenceCard activity={state.rendered} dropped={state.droppedImages} brief={warned} />
          </div>
          {!connected ? (
            <Strip text={t.connection[state.connection.type]} action={<ConnectionAction />} />
          ) : status === "refused" ? (
            <Strip text={s.refusedHelp} />
          ) : state.droppedImages[0] ? (
            <Strip text={s.droppedImage[state.droppedImages[0]] ?? ""} />
          ) : (
            <CompactCard activity={state.rendered} />
          )}
        </>
      ) : (
        <div className="grid h-full content-center justify-items-start gap-2 pb-3 low:gap-1">
          <Off />
          <h2 className="wide text-lg font-bold low:text-md">{state.reason.type === "nothing" ? s.emptyTitle : reason}</h2>
          <p className="max-w-[44ch] text-sm text-ink-2">{empty}</p>
          {!connected && !why[state.reason.type] && <ConnectionAction />}
        </div>
      )}
    </Monitor>
  );
}

function Strip({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="mt-auto -mx-[18px] flex min-h-10 shrink-0 items-center gap-2 bg-panel px-[18px] py-1.5 text-sm font-medium low:min-h-8 low:py-1">
      <WarningIcon weight="fill" className="size-4 shrink-0 text-ink-2" />
      <p className="me-auto leading-[1.3]">{text}</p>
      {action}
    </div>
  );
}

/** A screen that is switched off, and the draft that could go there. */
function Off() {
  return (
    <svg viewBox="0 0 132 56" aria-hidden className="mb-1 h-12 rtl:-scale-x-100 short:hidden">
      <path fill="var(--key)" d="M0 8h52v44H0z" />
      <path fill="var(--glass)" d="M4 14h44v34H4z" />
      <path fill="none" stroke="var(--edge)" strokeWidth="2" strokeDasharray="5 4" d="M81 9h50v42H81z" />
      <path fill="var(--ink-2)" d="M57 28h12v-5l8 7-8 7v-5H57z" />
    </svg>
  );
}

/** What the button says when a press would change nothing. */
const SAME: Record<LiveStatus, [text: () => string, icon: Icon]> = {
  live: [() => t.studio.isLive, CheckIcon],
  sending: [() => t.studio.sending, ClockIcon],
  waiting: [() => t.studio.waiting, ClockIcon],
  notConnected: [() => t.studio.notConnected, PlugsIcon],
  refused: [() => t.studio.refused, WarningIcon],
};

/** Between the two screens: moves the draft to the live one. */
export function GoLive({ draft, wrong, onFix }: {
  draft: Draft;
  /** The first field that has to be changed before. */
  wrong: string | null;
  onFix: () => void;
}) {
  const state = useModel((m) => m.state);
  const hold = useModel((m) => m.settings.manualHold);
  const auto = useModel(automatic);
  const [busy, setBusy] = useState(false);
  const s = t.studio;
  const chosen = state.profile === draft.profile.id ? liveStatus(state) : null;
  const same = chosen && !draft.dirty ? SAME[chosen] : null;
  const off = !!same || busy || !!wrong;
  const send = async () => {
    setBusy(true);
    await goLive(draft.profile.id, null, state.private);
    setBusy(false);
  };
  const text = same ? same[0]() : state.private ? s.leavePrivateAndGoLive : state.paused ? s.resumeAndGoLive : chosen === "live" ? s.updateLive : s.goLive;
  const Icon = same?.[1] ?? ArrowRightIcon;
  return (
    <div className="flex flex-col items-center justify-center gap-2 pb-11 text-center text-sm text-ink-2 low:gap-1 low:pb-8 tight:pb-1">
      <button
        id="go-live"
        type="button"
        data-surface=""
        aria-disabled={off || undefined}
        aria-describedby={wrong ? "go-live-reason" : undefined}
        aria-keyshortcuts="Control+Enter"
        title={off ? undefined : s.goLiveHint}
        onClick={off ? undefined : send}
        className={cn(
          "wide grid min-h-23 w-full place-content-center justify-items-center gap-1.5 rounded-md bg-act px-1.5 py-2 text-lg leading-tight font-bold text-act-ink low:min-h-18 tight:min-h-12 tight:grid-flow-col tight:items-center",
          "shadow-[0_4px_0_var(--key-lo)] transition-[translate,background-color,box-shadow] hover:bg-act-hi active:translate-y-[3px] active:shadow-[0_1px_0_var(--key-lo)]",
          "aria-disabled:translate-y-[3px] aria-disabled:bg-key aria-disabled:text-ink-2 aria-disabled:shadow-[0_1px_0_var(--key-lo)]",
          text.length > 14 && "text-md",
          text.length > 20 && "low:text-sm",
        )}
      >
        <Icon weight="bold" className={cn("size-5", !same && "rtl:-scale-x-100")} />
        {text}
      </button>
      {wrong ? (
        <button id="go-live-reason" type="button" onClick={onFix} className="mt-1 rounded-md px-1 py-1 leading-[1.3] font-medium text-bad underline underline-offset-2 hover:no-underline">
          {s.fix(fieldName(wrong))}
        </button>
      ) : (
        auto && (
          <Menu
            align="center"
            trigger={
              <button type="button" className="grid justify-items-center gap-px rounded-md px-1.5 py-1 leading-[1.3] hover:bg-key data-popup-open:bg-key">
                {s.stay}
                <b className="font-semibold text-ink">
                  {holdText(hold)}
                  <CaretDownIcon weight="bold" className="ms-1 inline size-3" />
                </b>
              </button>
            }
            entries={holds(true).map((h) => ({ label: holdText(h), onClick: () => void attempt(() => changeSettings({ manualHold: h }), t.settings.notSaved) }))}
          />
        )
      )}
    </div>
  );
}
