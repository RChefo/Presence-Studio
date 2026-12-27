import {
  ArrowRightIcon, CaretDownIcon, CheckIcon, ClockIcon, type Icon, PlugsIcon, WarningIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import type { Draft } from "@/engine/draft";
import { changeSettings, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { keepFocus } from "@/lib/focus";
import { Button } from "@/ui/button";
import { Menu } from "@/ui/menu";
import { attempt } from "@/ui/toast";
import { apply, saveDraft } from "./actions";
import { fieldName } from "./issues";
import { NewProfile } from "./keys";
import { useUpload } from "./uploads";
import { type LiveStatus, automatic, holdText, holds, liveStatus } from "./live";

/** What the button says when a press would change nothing. */
const SAME: Record<LiveStatus, [text: () => string, icon: Icon]> = {
  live: [() => t.studio.isLive, CheckIcon],
  sending: [() => t.studio.sending, ClockIcon],
  waiting: [() => t.studio.waiting, ClockIcon],
  notConnected: [() => t.studio.notConnected, PlugsIcon],
  refused: [() => t.studio.refused, WarningIcon],
};

export function Publish({ draft, wrong, onFix, ready }: {
  draft: Draft;
  ready: boolean;
  /** The first field that has to be changed before. */
  wrong: string | null;
  onFix: () => void;
}) {
  const state = useModel((m) => m.state);
  const hold = useModel((m) => m.settings.manualHold);
  const auto = useModel(automatic);
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const uploading = !!useUpload();
  const s = t.studio;
  const chosen = state.profile === draft.profile.id ? liveStatus(state) : null;

  const updating = !!chosen && !state.private && !state.paused;
  const same = chosen && updating && !draft.dirty ? SAME[chosen] : null;
  const sending = busy === "send" && !same && !uploading;
  const text = sending ? s.sending : same ? same[0]() : state.private ? t.cutout.leave : state.paused ? t.cutout.resume : t.cutout.apply;
  const Symbol = sending ? ClockIcon : same?.[1] ?? ArrowRightIcon;
  const send = async (saveOnly: boolean) => {
    setBusy(saveOnly ? "save" : "send");
    try {
      await (saveOnly ? saveDraft : apply)(draft.profile.id);
    } finally {
      setBusy(null);
      if (saveOnly) keepFocus("#go-live", "#draft-more");
    }
  };

  return (
    <footer className="cut-actions">
      <NewProfile />
      {wrong ? (
        <button id="go-live-reason" type="button" onClick={onFix} className="cut-fix">
          {s.fix(fieldName(wrong))}
        </button>
      ) : auto && !updating && (
        <Menu
          align="center"
          trigger={
            <button type="button" className="cut-hold" title={holdText(hold)}>
              <span dir="auto">{hold.type === "untilChange" ? t.workshop.duration : holdText(hold)}</span>
              <CaretDownIcon weight="bold" size={13} />
            </button>
          }
          entries={holds(true).map((h) => ({
            label: holdText(h), current: holdText(h) === holdText(hold),
            onClick: () => void attempt(() => changeSettings({ manualHold: h }), t.settings.notSaved),
          }))}
        />
      )}
      {draft.dirty && !updating && (
        <Button busy={busy === "save"} idle={busy === "send"} aria-keyshortcuts="Control+S" onClick={() => void send(true)}>{t.common.save}</Button>
      )}
      <Button
        id="go-live"
        data-profile={draft.profile.id}
        variant={same || sending ? "normal" : "primary"}
        size="lg"
        className="cut-send"
        aria-busy={sending || chosen === "sending" || undefined}
        idle={!!busy || !!same || !!wrong || !ready}
        aria-describedby={wrong ? "go-live-reason" : undefined}
        aria-keyshortcuts={updating ? "Control+Enter Control+S" : "Control+Enter"}
        title={same || wrong || !ready ? undefined : s.goLiveHint}
        onClick={() => void send(false)}
      >
        {text}
        <Symbol weight="bold" className={same ? undefined : "rtl:-scale-x-100"} />
      </Button>
    </footer>
  );
}
