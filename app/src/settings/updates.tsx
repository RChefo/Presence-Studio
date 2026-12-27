import { ArrowRightIcon, ArrowSquareOutIcon } from "@phosphor-icons/react";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { Button } from "@/ui/button";
import { Problem } from "@/ui/input";
import { Segmented } from "@/ui/segmented";
import { Group, SettingRow } from "@/ui/setting";
import { SwitchRow } from "@/ui/switch";
import { Changelog } from "@/updates/changelog";
import { UpdateProgress } from "@/updates/notice";
import { check, install, isWorking, setStep, useStep, useSupported } from "@/updates/state";
import { openLink } from "@/lib/native";
import { change, REPOSITORY } from "./index";

export function Updates() {
  const updates = useModel((m) => m.settings.updates);
  const version = useModel((m) => m.state.version);
  const update = useModel((m) => m.state.update);
  const supported = useSupported();
  const step = useStep();
  const checking = step.type === "checking";
  const working = isWorking(step);
  const failed = step.type === "installFailed";
  const locked = !supported || checking || working;
  const u = t.settings.updates;

  if (supported === false) {
    return (
      <Group>
        <SettingRow label={u.current(version)} hint={u.unsupported}>
          <Button className="h-9" onClick={() => openLink(`${REPOSITORY}/releases`)}>
            {t.workshop.releases}<ArrowSquareOutIcon />
          </Button>
        </SettingRow>
      </Group>
    );
  }

  return (
    <>
      <Group>
        <SettingRow label={u.current(version)}>
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5 tight:justify-start">
            <div role="status" className="max-w-[30ch] text-sm text-ink-2 empty:sr-only">
              {step.type === "newest" && <p>{u.upToDate}</p>}
              {step.type === "checkFailed" && <Problem>{u.checkFailed}</Problem>}
              {step.type === "idle" && update && <span className="sr-only">{u.available(update.version)}</span>}
            </div>
            <Button variant={update ? "normal" : "primary"} aria-label={u.check} busy={checking} disabled={!supported || working} onClick={check}>
              {u.check}
            </Button>
          </div>
        </SettingRow>
        <SwitchRow
          label={u.auto}
          hint={u.autoHint}
          checked={updates.automatic}
          disabled={!supported}
          onChange={(automatic) => change({ updates: { ...updates, automatic } })}
        />
        <SettingRow label={u.channel} hint={u.channelHint}>
          <div className="min-w-0">
            {locked && <span className="sr-only">{u.channels[updates.channel]}</span>}
            <div inert={locked} className="inert:opacity-50">
              <Segmented
                label={u.channel}
                value={updates.channel}
                onChange={(channel) => {
                  setStep({ type: "idle" });
                  change({ updates: { ...updates, channel } });
                }}
                options={(["stable", "beta"] as const).map((value) => ({ value, label: u.channels[value] }))}
                className="w-40 max-w-full"
              />
            </div>
          </div>
        </SettingRow>
      </Group>
      {(update || working || failed) && (
        <section className="grid min-w-0 gap-4 border-s-4 border-act bg-panel p-5 wrap-anywhere tight:p-3">
          <div className="flex flex-wrap items-center gap-3">
            {update && (
              <div className="me-auto">
                <h2 className="wide text-xl font-bold">{u.updateTitle}</h2>
                <p className="nums mt-1 flex flex-wrap items-center gap-x-4 text-sm text-ink-2">
                  <span className="sr-only">{u.fromTo(version, update.version)}</span>
                  <span aria-hidden className="flex min-w-0 items-center gap-2">
                    <bdi dir="ltr">{version}</bdi>
                    <ArrowRightIcon className="size-3.5 shrink-0 rtl:rotate-180" />
                    <bdi dir="ltr" className="font-bold text-ink">{update.version}</bdi>
                  </span>
                  {update.date && <time dateTime={update.date}>{u.date(update.date)}</time>}
                </p>
              </div>
            )}
            <div role="status" className="empty:sr-only">{failed && <Problem>{u.failed}</Problem>}</div>
            {working ? (
              <UpdateProgress step={step} />
            ) : update && (
              <Button variant="primary" disabled={locked} onClick={install}>
                {failed ? u.retry : u.install}
              </Button>
            )}
          </div>
          {update && <Changelog notes={update.notes} />}
        </section>
      )}
    </>
  );
}
