import type { AppRef } from "@bindings/AppRef";
import type { DetectionMode } from "@bindings/DetectionMode";
import { DotsSixVerticalIcon, DotsThreeIcon, PlusIcon } from "@phosphor-icons/react";
import { call, changeSettings, editLibrary, get, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { heading, keepFocus, neighbour, row } from "@/lib/focus";
import { liveStatus } from "@/studio/live";
import { addTemplate } from "@/templates/apply";
import { starter } from "@/templates/catalogue";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { Menu } from "@/ui/menu";
import { NumberInput } from "@/ui/number-input";
import { PageHeader } from "@/ui/page";
import { ProfileSelect } from "@/ui/profile-select";
import { moved, useReorder } from "@/ui/reorder";
import { Segmented } from "@/ui/segmented";
import { Group, SettingRow } from "@/ui/setting";
import { SwitchRow } from "@/ui/switch";
import { attempt, sayUndo } from "@/ui/toast";
import { type AppChoice, AppIcon, AppPicker, useAppName } from "./picker";

export const setApps = (apps: AppRef[]) => {
  const before = get().library.apps;
  editLibrary({ apps });
  return attempt(async () => {
    try {
      editLibrary({ apps: await call("setApps", { apps }) });
    } catch (e) {
      editLibrary({ apps: before });
      throw e;
    }
  });
};

export const setDetection = (on: boolean) =>
  attempt(() => changeSettings({ detection: { ...get().settings.detection, enabled: on } }), t.settings.notSaved);

export function Apps() {
  const apps = useModel((m) => m.library.apps);
  const { detection, idle } = useModel((m) => m.settings);
  const can = useModel((m) => m.state.capabilities);
  const set = (change: Partial<typeof detection>) => attempt(() => changeSettings({ detection: { ...detection, ...change } }), t.settings.notSaved);
  const setIdle = (change: Partial<typeof idle>) => attempt(() => changeSettings({ idle: { ...idle, ...change } }), t.settings.notSaved);

  const add = async (choice: AppChoice) => {
    const known = get().knownApps.find((k) => k.id === choice.id);
    // A matching profile is used if there is one, and made from the starter otherwise.
    const template = known && starter(known.starter);
    let profile = template ? get().library.profiles.find((p) => p.icon === template.icon)?.id : undefined;
    if (!profile && template) profile = (await addTemplate(template, false))?.id;
    const added = await setApps([...get().library.apps, { ...choice, profile: profile ?? null, ignored: false, privacy: { hideName: false, hideDetails: false } }]);
    if (added && !get().settings.detection.enabled) void setDetection(true);
  };
  const ids = apps.map((a) => a.id);
  const reorder = useReorder({ ids, onOrder: (next) => void setApps(next.map((id) => apps.find((a) => a.id === id)!)) });

  return (
    <div className="relative h-full overflow-y-auto pb-6">
      <PageHeader title={t.apps.title} subtitle={t.apps.subtitle}>
        <AppPicker
          exclude={ids}
          onPick={add}
          trigger={
            <Button variant="primary">
              <PlusIcon weight="bold" />
              {t.apps.add}
            </Button>
          }
        />
      </PageHeader>
      <div className="stage grid grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)] gap-8 px-6 narrow:grid-cols-1 tight:px-4">
        <div className="min-w-0">
          {!detection.enabled && (
            <div className="mb-4 grid justify-items-start gap-2 bg-panel p-4">
              <p className="font-medium">{t.apps.detectionOff}</p>
              <p className="max-w-[62ch] text-sm text-ink-2">{t.apps.detectionHow}</p>
              <Button variant="primary" className="mt-1" disabled={!can.foreground && !can.launches} onClick={() => setDetection(true)}>
                {t.automations.turnOnDetection}
              </Button>
              {!can.foreground && <p className="text-sm text-ink-2">{t.apps.unsupported}</p>}
            </div>
          )}
          {apps.length ? (
            <ul className="relative">
              {apps.map((a, i) => (
                <li key={a.id} data-row={a.id} className={cn("relative", reorder.dragged === a.id && "z-10")} style={reorder.style(i)}>
                  <Row
                    app={a}
                    odd={i % 2 === 0}
                    grip={reorder.grip(i)}
                    onMove={(by) => void setApps(moved(apps, i, i + by))}
                    onChange={(change) => void setApps(apps.map((x) => (x.id === a.id ? { ...x, ...change } : x)))}
                    onRemove={async () => {
                      const removed = setApps(apps.filter((x) => x.id !== a.id));
                      keepFocus(row(neighbour(ids, a.id)), heading);
                      if (!(await removed)) return;
                      sayUndo(t.apps.removed(a.name), () => {
                        // The others may have changed since.
                        const now = get().library.apps;
                        const at = Math.min(i, now.length);
                        void setApps([...now.slice(0, at), a, ...now.slice(at)]);
                        keepFocus(row(a.id), heading);
                      });
                    }}
                  />
                </li>
              ))}
            </ul>
          ) : (
            detection.enabled && (
              <div className="grid justify-items-start gap-1.5 py-4">
                <h2 className="wide text-lg font-bold">{t.apps.emptyTitle}</h2>
                <p className="max-w-[52ch] text-ink-2">{t.apps.emptyText}</p>
              </div>
            )
          )}
        </div>
        <div>
          <Group title={t.apps.behaviour}>
            <SwitchRow label={t.apps.detection} hint={detection.enabled ? t.apps.detectionHow : undefined} checked={detection.enabled} disabled={!detection.enabled && !can.foreground && !can.launches} onChange={setDetection} />
            <div className="grid gap-2 py-2.5">
              <span className="font-medium">{t.apps.mode}</span>
              <Segmented
                label={t.apps.mode}
                value={detection.mode}
                onChange={(mode: DetectionMode) => set({ mode })}
                options={[
                  { value: "foreground", label: t.apps.modes.foreground },
                  { value: "order", label: t.apps.modes.order },
                ]}
                className="auto-cols-auto grid-flow-row"
              />
            </div>
            <SettingRow label={t.apps.delay} hint={t.apps.delayHint}>
              <NumberInput label={t.apps.delay} value={detection.delayS} max={600} unit={t.common.secondsUnit} onChange={(delayS) => set({ delayS })} />
            </SettingRow>
            <SettingRow label={t.apps.linger}>
              <NumberInput label={t.apps.linger} value={detection.lingerS} max={3600} unit={t.common.secondsUnit} onChange={(lingerS) => set({ lingerS })} />
            </SettingRow>
            <SwitchRow label={t.apps.manualFirst} checked={detection.manualFirst} onChange={(manualFirst) => set({ manualFirst })} />
          </Group>
          <Group title={t.apps.when}>
            <SwitchRow label={t.apps.idle} checked={idle.enabled} disabled={!can.idle && !idle.enabled} onChange={(enabled) => setIdle({ enabled })}>
              <div className="mt-1.5">
                <NumberInput label={t.apps.idle} value={idle.minutes} min={1} max={600} unit={t.common.minutesUnit} disabled={!idle.enabled} onChange={(minutes) => setIdle({ minutes })} />
              </div>
            </SwitchRow>
            <SwitchRow label={t.apps.lock} checked={idle.onLock} disabled={!can.lock && !idle.onLock} onChange={(onLock) => setIdle({ onLock })} />
          </Group>
        </div>
      </div>
    </div>
  );
}

function Row({ app: a, odd, grip, onMove, onChange, onRemove }: {
  app: AppRef;
  odd: boolean;
  grip: ReturnType<ReturnType<typeof useReorder>["grip"]>;
  onMove: (by: number) => void;
  onChange: (change: Partial<AppRef>) => void;
  onRemove: () => void;
}) {
  const name = useAppName(a.id);
  const front = useModel((m) => {
    const f = m.state.foreground;
    return !!f && (f.id === a.id || a.keys.includes(f.key)) ? f : null;
  });
  const live = useModel((m) => m.state.reason.type === "app" && m.state.reason.id === a.id && liveStatus(m.state) === "live");
  const hidden = [a.privacy.hideName && t.apps.hideName, a.privacy.hideDetails && t.apps.hideDetails].filter(Boolean).join(", ");
  return (
    <div
      data-bar={live ? "on" : ""}
      className={cn(
        "grid min-h-[49px] grid-cols-[24px_20px_minmax(0,1fr)_minmax(0,190px)_28px] items-center gap-3 border-s-4 border-transparent ps-1 pe-2 tight:grid-cols-[24px_20px_minmax(0,1fr)_28px] tight:gap-y-1 tight:py-2",
        odd ? "bg-panel" : "bg-room",
        live && "border-live",
      )}
    >
      <button
        type="button"
        aria-label={`${t.profiles.drag}: ${name}`}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        {...grip}
        onKeyDown={(e) => {
          const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
          if (!by || !e.altKey) return;
          e.preventDefault();
          onMove(by);
        }}
        className="grid size-6 touch-none place-items-center text-ink-3 hover:text-ink"
      >
        <DotsSixVerticalIcon weight="bold" />
      </button>
      <AppIcon path={front?.path} />
      <span className="min-w-0">
        <b dir="auto" className="block truncate font-semibold">
          {name}
        </b>
        {(front || hidden) && <span className="block truncate text-xs text-ink-2">{[front && t.apps.inFront, hidden].filter(Boolean).join(" · ")}</span>}
      </span>
      {a.ignored ? (
        <span className="text-sm text-ink-2 tight:col-start-3 tight:row-start-2">{t.apps.ignored}</span>
      ) : (
        <ProfileSelect label={`${t.automations.profile}: ${name}`} value={a.profile} none={t.apps.noProfile} onChange={(profile) => onChange({ profile })} className="w-full tight:col-start-3 tight:row-start-2" />
      )}
      <Menu
        align="end"
        trigger={
          <IconButton data-main="" label={`${t.common.more}: ${name}`} className="tight:col-start-4 tight:row-start-1">
            <DotsThreeIcon weight="bold" />
          </IconButton>
        }
        entries={[
          { label: t.apps.ignore, checked: a.ignored, onChange: (ignored) => onChange({ ignored }) },
          { label: t.apps.hideName, checked: a.privacy.hideName, onChange: (hideName) => onChange({ privacy: { ...a.privacy, hideName } }) },
          { label: t.apps.hideDetails, checked: a.privacy.hideDetails, onChange: (hideDetails) => onChange({ privacy: { ...a.privacy, hideDetails } }) },
          "line",
          { label: t.common.remove, danger: true, onClick: onRemove },
        ]}
      />
    </div>
  );
}
