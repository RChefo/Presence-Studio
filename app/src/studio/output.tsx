import { Popover } from "@base-ui/react/popover";
import {
  BroadcastIcon, CaretDownIcon, ClockIcon, DotsThreeIcon, EyeIcon, EyeSlashIcon, PauseIcon, PlayIcon, WarningIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { ProfilePicture } from "@/art";
import { Discord, type DiscordTheme } from "@/discord";
import { call, useModel } from "@/engine/store";
import { direction, t } from "@/i18n";
import { keepFocus } from "@/lib/focus";
import { reasonText } from "@/lib/reason";
import { duration } from "@/lib/time";
import { Button } from "@/ui/button";
import { type Entry, Menu } from "@/ui/menu";
import { attempt } from "@/ui/toast";
import { ConnectionAction, useConnectionText } from "./connection";
import { useSignal } from "./feedback";
import { automatic, liveStatus } from "./live";

/** The title bar always describes the engine's output, even when another draft is open. */
export function Output() {
  const [opened] = useState(Date.now);
  const state = useModel((m) => m.state);
  const library = useModel((m) => m.library);
  const settings = useModel((m) => m.settings);
  const knownApps = useModel((m) => m.knownApps);
  const reason = reasonText({ state, library, settings, knownApps });
  const s = t.studio;
  const profile = library.profiles.find((p) => p.id === state.profile);
  const connection = state.connection;
  const status = liveStatus(state);
  const about = useConnectionText();
  const blocked = state.private || state.paused || state.reason.type === "idle" || state.reason.type === "locked";
  const live = !blocked && status === "live";
  const rejected = status === "refused";
  const signal = useSignal(state.profile, live && state.confirmed, connection.type, rejected);
  const auto = automatic({ library, settings });
  const active = !blocked && !!state.rendered;
  const pauseItems: Entry[] = [];
  const dropped = live ? state.droppedImages : [];
  const warning = rejected || dropped.length > 0 || connection.type !== "connected";
  const Icon = blocked ? (state.paused && !state.private ? PauseIcon : EyeSlashIcon)
    : warning ? WarningIcon : live ? BroadcastIcon : status === "sending" ? ClockIcon : EyeSlashIcon;
  const label = blocked ? reason
    : connection.type !== "connected" ? about.short
    : live ? (profile ? t.cutout.onDiscord(profile.name) : s.othersSee)
    : rejected ? s.refused : status === "sending" ? s.sending : t.cutout.nothing;
  const onAir = !blocked && connection.type === "connected" && live && profile?.name;
  const explanation = state.private ? s.privateText : state.paused ? s.pausedText : blocked ? s.awayText
    : rejected ? s.refusedHelp : status === "waiting" && connection.type === "searching" ? t.cutout.waiting
    : status === "waiting" && profile ? s.outcome.waiting(profile.name)
    : !status && state.reason.type === "rule" ? s.ruleText : !status ? s.emptyText : reason;
  const until = (label: string, run: (minutes: number) => void): Entry => ({
    label, items: [30, 60, 120, 480].map((m) => ({ label: duration(m), onClick: () => run(m) })),
  });
  const pause = (minutes: number | null) => attempt(() => call("pause", { minutes }));
  const hide = (on: boolean, minutes: number | null = null) => attempt(() => call("setPrivate", { on, minutes }));
  const theme: DiscordTheme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
  if (!active && auto && !state.paused) {
    pauseItems.push({ label: t.workshop.pauseAutomatic, icon: <PauseIcon weight="fill" />, onClick: () => void pause(null) });
  }
  if (active || auto || state.paused) pauseItems.push(until(s.pauseFor, pause));

  const pauseLabel = state.paused ? s.resume : s.pause;

  return (
    <div data-tauri-drag-region className="cut-output" dir={direction()}>
      <Popover.Root>
        <Popover.Trigger ref={signal} className="cut-signal" title={dropped[0] ? s.droppedImage[dropped[0]] : label}
          data-live={live || undefined} data-warning={warning && !blocked || undefined}>
          {live && profile && (
            <span key={profile.id} className="cut-stamp"><ProfilePicture icon={profile.icon} color={profile.color} /></span>
          )}
          <Icon size={17} weight={blocked || warning ? "fill" : "bold"} />
          <span role="status" dir="auto" className="truncate" data-short={onAir || undefined}>
            <span>{label}</span>
            {/* In a very narrow bar only the name is cut. */}
            {onAir && <span><span>{s.live} ·</span><bdi>{onAir}</bdi></span>}
          </span>
          {dropped[0] && <span className="sr-only">{s.droppedImage[dropped[0]]}</span>}
          <CaretDownIcon size={12} weight="bold" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" sideOffset={6} collisionPadding={6} className="z-50">
            <Popover.Popup className="pop zoomed grid max-h-(--room-y) w-[336px] max-w-(--room-x) justify-items-start gap-2 overflow-y-auto rounded-lg bg-glass p-4 shadow-pop outline-none">
              <Popover.Title className="text-body font-bold wrap-anywhere"><bdi>{label}</bdi></Popover.Title>
              <Popover.Description className="text-sm text-ink-2"><bdi>{explanation}</bdi></Popover.Description>
              {state.rendered && !blocked && (
                <>
                  {!live && <p className="text-sm"><bdi>{s.offline}</bdi></p>}
                  <Discord theme={theme} activity={state.rendered} createdMs={state.sinceMs ?? opened} dropped={state.droppedImages} />
                </>
              )}
              {dropped.map((part) => <p key={part} className="text-sm text-bad"><bdi>{s.droppedImage[part]}</bdi></p>)}
              {state.private && state.paused && <p><bdi>{s.pausedText}</bdi></p>}
              <p className="mt-1 text-sm font-semibold">
                {about.title}
              </p>
              <p className="text-sm text-ink-2"><bdi>{about.help}</bdi></p>
              <ConnectionAction />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {(active || state.paused) && (
        <Button className="cut-interrupt" variant={state.paused ? "primary" : "normal"} aria-label={pauseLabel} title={pauseLabel}
          onClick={async () => {
            if (state.paused) {
              await attempt(() => call("resume"));
              keepFocus(".cut-signal");
            } else await pause(null);
          }}>
          {state.paused ? <PlayIcon weight="fill" /> : <PauseIcon weight="fill" />}<span>{pauseLabel}</span>
        </Button>
      )}
      <Button className="cut-interrupt" variant="quiet" aria-label={state.private ? s.endPrivate : s.private} title={state.private ? s.endPrivate : s.private} onClick={() => hide(!state.private)}>
        {state.private ? <EyeIcon /> : <EyeSlashIcon />}<span>{state.private ? s.endPrivate : s.private}</span>
      </Button>
      <Menu
        align="end"
        trigger={<Button size="icon" variant="quiet" aria-label={t.cutout.sharing} title={t.cutout.sharing}><DotsThreeIcon weight="bold" /></Button>}
        entries={[
          ...pauseItems,
          until(s.privateFor, (m) => hide(true, m)),
          "line",
          { label: s.clear, disabled: !state.rendered, onClick: () => attempt(() => call("clear")) },
          { label: s.automationsResume, disabled: !state.holding, onClick: () => attempt(() => call("resumeAutomations")) },
        ]}
      />
    </div>
  );
}
