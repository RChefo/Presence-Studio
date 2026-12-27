import type { AppRef } from "@bindings/AppRef";
import type { DetectionMode } from "@bindings/DetectionMode";
import { ArrowRightIcon, DotsSixVerticalIcon, DotsThreeIcon, PlusIcon } from "@phosphor-icons/react";
import { ProfilePicture } from "@/art";
import { TILES } from "@/templates/format";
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
import { AutomaticHeader } from "@/ui/page";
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

  const suggest = (choice: AppChoice) => {
    const m = get();
    const known = m.knownApps.find((k) => k.id === choice.id);
    const template = known && starter(known.starter);
    return { template, profile: template && m.library.profiles.find((p) => p.icon === template.icon) };
  };
  const add = async (choice: AppChoice) => {
    const match = suggest(choice);
    const { template } = match;
    let profile = match.profile?.id;
    if (!profile && template) {
      profile = (await addTemplate(template, false))?.id;
      if (!profile) return;
    }
    const added = await setApps([...get().library.apps, { ...choice, profile: profile ?? null, ignored: false, privacy: { hideName: false, hideDetails: false } }]);
    if (added && !apps.length) keepFocus(row(choice.id), heading);
    if (added && (can.foreground || can.launches) && !get().settings.detection.enabled) void setDetection(true);
  };
  const ids = apps.map((a) => a.id);
  const reorder = useReorder({ ids, onOrder: (next) => void setApps(next.map((id) => apps.find((a) => a.id === id)!)) });

  const picker = (
    <AppPicker
      exclude={ids}
      onPick={add}
      hint={!detection.enabled && (can.foreground || can.launches) ? t.workshop.enableHint : undefined}
      result={(choice) => {
        const { template, profile } = suggest(choice);
        if (!template) return null;
        return (
          <span className="ms-auto flex max-w-[48%] items-center gap-1.5 text-xs font-semibold">
            <ArrowRightIcon className="rtl:-scale-x-100" />
            <span className="size-5 shrink-0 overflow-hidden rounded-sm">
              <ProfilePicture icon={template.icon} color={TILES[template.category]} />
            </span>
            <bdi className="truncate">{profile?.name ?? template.name}</bdi>
          </span>
        );
      }}
      trigger={
        <Button variant="primary" size={apps.length ? "md" : "lg"} className={apps.length ? undefined : "mt-1.5"}>
          <PlusIcon weight="bold" />
          {t.workshop.linkApp}
        </Button>
      }
    />
  );

  return (
    <div className="work-scroll">
      <AutomaticHeader apps>{apps.length > 0 && picker}</AutomaticHeader>
      <div className="work-auto" data-empty={!apps.length || undefined}>
        <div className="min-w-0">
          <h2 className="mb-4 text-lg font-bold">{t.apps.subtitle}</h2>
          {apps.length > 0 && !detection.enabled && (
            <div className="mb-4 grid justify-items-start gap-2 rounded-lg bg-panel p-4">
              <p className="font-medium">{t.apps.detectionOff}</p>
              <p className="max-w-[62ch] text-sm text-ink-2">{t.apps.detectionHow}</p>
              <Button variant="primary" className="mt-1" disabled={!can.foreground && !can.launches} onClick={() => setDetection(true)}>
                {t.automations.turnOnDetection}
              </Button>
              {!can.foreground && <p className="text-sm text-ink-2">{t.apps.unsupported}</p>}
            </div>
          )}
          {apps.length ? (
            <ul className="relative divide-y divide-rule">
              {apps.map((a, i) => (
                <li key={a.id} data-row={a.id} className={cn("relative", reorder.dragged === a.id && "z-10")} style={reorder.style(i)}>
                  <Row
                    app={a}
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
            <div className="work-blank">
              <span className="flex items-center gap-4" aria-hidden>
                <AppIcon className="size-10" />
                <ArrowRightIcon className="text-act rtl:-scale-x-100" />
                <span className="size-14 overflow-hidden rounded-md"><ProfilePicture icon="coding" color="teal" /></span>
              </span>
              <h2 className="text-lg font-bold">{t.apps.emptyTitle}</h2>
              <p className="max-w-[42ch] text-ink-2">{t.workshop.linkHint}</p>
              {picker}
            </div>
          )}
        </div>
        <aside>
          <details key={String(!!apps.length)} open={apps.length > 0 || undefined}>
            <summary className="cursor-pointer text-lg font-bold">{t.apps.behaviour}</summary>
            <Group>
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
              <SwitchRow label={t.apps.manualFirst} hint={<span className="text-xs">{t.apps.manualFirstHint}</span>}
                checked={detection.manualFirst} onChange={(manualFirst) => set({ manualFirst })} />
            </Group>
          </details>
          <details key={apps.length ? "away" : "empty-away"} open={apps.length > 0 || undefined}>
            <summary className="cursor-pointer text-lg font-bold">{t.apps.when}</summary>
            <Group>
              <SwitchRow label={t.apps.idle} checked={idle.enabled} disabled={!can.idle && !idle.enabled} onChange={(enabled) => setIdle({ enabled })}>
                <div className="mt-1.5">
                  <NumberInput label={t.apps.idle} value={idle.minutes} min={1} max={600} unit={t.common.minutesUnit} disabled={!idle.enabled} onChange={(minutes) => setIdle({ minutes })} />
                </div>
              </SwitchRow>
              <SwitchRow label={t.apps.lock} checked={idle.onLock} disabled={!can.lock && !idle.onLock} onChange={(onLock) => setIdle({ onLock })} />
            </Group>
          </details>
        </aside>
      </div>
    </div>
  );
}

function Row({ app: a, grip, onMove, onChange, onRemove }: {
  app: AppRef;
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
        "app-link",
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
      <AppIcon path={front?.path} className="size-7" />
      <span className="min-w-0">
        <b dir="auto" title={name} className="block truncate text-body font-bold">
          {name}
        </b>
        {(front || hidden) && <span className="block truncate text-xs text-ink-2">{[front && t.apps.inFront, hidden].filter(Boolean).join(" · ")}</span>}
      </span>
      <ArrowRightIcon aria-hidden className="text-act rtl:-scale-x-100 tight:hidden" />
      {a.ignored ? (
        <span className="text-sm text-ink-2 tight:col-start-3 tight:row-start-2">{t.apps.ignored}</span>
      ) : (
        <ProfileSelect label={`${t.automations.profile}: ${name}`} value={a.profile} none={t.apps.noProfile} onChange={(profile) => onChange({ profile })} className="w-full tight:col-start-3 tight:row-start-2" />
      )}
      <Menu
        align="end"
        trigger={
          <IconButton data-main="" label={`${t.common.more} · ${name}`} className="tight:col-start-4 tight:row-start-1">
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
