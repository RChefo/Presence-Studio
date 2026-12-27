import type { Action } from "@bindings/Action";
import type { Condition } from "@bindings/Condition";
import type { Rule } from "@bindings/Rule";
import type { RuleTest } from "@bindings/RuleTest";
import type { Trigger } from "@bindings/Trigger";
import { CheckCircleIcon, CircleIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { type AppChoice, AppPicker } from "@/apps/picker";
import { setApps, setDetection } from "@/apps";
import { call, get, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon } from "@/lib/focus";
import { SITE } from "@/lib/site";
import { minuteToText, textToMinute } from "@/lib/time";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { IconButton } from "@/ui/icon-button";
import { Input, Problem } from "@/ui/input";
import { Menu } from "@/ui/menu";
import { NumberInput } from "@/ui/number-input";
import { ProfileSelect } from "@/ui/profile-select";
import { Segmented } from "@/ui/segmented";
import { Select } from "@/ui/select";
import { appName, needsDetection } from "./describe";
import { setRules } from "./index";

const CONDITIONS = ["appActive", "appRunning", "timeBetween", "idleFor", "locked", "mediaPlaying", "siteActive"] as const;
const TRIGGERS = ["appOpened", "appClosed", "atTime"] as const;
const ACTIONS = ["activate", "rotate", "pause", "restorePrevious"] as const;
const EVERY_DAY = 127;

export const newRule = (): Rule => ({
  id: "",
  name: "",
  enabled: true,
  trigger: null,
  join: "all",
  conditions: [{ type: "appRunning", app: "" }],
  action: { type: "activate", profile: "" },
  delayS: 0,
  cooldownS: 0,
});

function blank(type: Condition["type"] | Trigger["type"]): Condition | Trigger {
  switch (type) {
    case "timeBetween":
      return { type, from: 9 * 60, to: 17 * 60, days: 0b0011111 };
    case "atTime":
      return { type, minute: 9 * 60, days: EVERY_DAY };
    case "idleFor":
      return { type, minutes: 10 };
    case "siteActive":
      return { type, site: "" };
    case "locked":
    case "mediaPlaying":
      return { type };
    default:
      return { type, app: "" };
  }
}
const isTrigger = (type: string): type is Trigger["type"] => (TRIGGERS as readonly string[]).includes(type);

/** What still has to be filled in, or null. */
function empty(c: Condition | Trigger): string | null {
  if ("app" in c) return c.app ? null : t.automations.pickApp;
  if ("site" in c) return SITE.test(c.site) ? null : t.automations.pickSite;
  return null;
}

export function RuleDialog({ rule, onClosed }: { rule: Rule; onClosed: () => void }) {
  const [open, setOpen] = useState(true);
  const [r, setR] = useState(rule);
  const [test, setTest] = useState<RuleTest | null>(null);
  const [testError, setTestError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = useModel((m) => m.state);
  const detection = useModel((m) => m.settings.detection.enabled);
  const edit = (change: Partial<Rule>) => setR({ ...r, ...change });

  const rows: (Condition | Trigger)[] = [...(r.trigger ? [r.trigger] : []), ...r.conditions];
  const missingApp = rows.some((row) => "app" in row && !row.app);
  const missingProfile = r.action.type === "activate" && !r.action.profile;
  const shortRotation = r.action.type === "rotate" && r.action.profiles.length < 2;
  const incomplete = rows.some(empty) || missingProfile || shortRotation;
  const prompt = missingApp && missingProfile ? t.workshop.testHint : rows.map(empty).find(Boolean)
    ?? (shortRotation ? t.automations.problems.rotationTooShort : missingProfile ? t.automations.pickProfile : t.workshop.incomplete);

  // Answers "would this apply right now?" while the rule is being written.
  useEffect(() => {
    let on = true;
    setTestError(false);
    setTest(null);
    if (incomplete) return;
    void call("testRule", { rule: { ...r, enabled: true } }).then(
      (x) => { if (on) setTest(x); },
      () => { if (on) setTestError(true); },
    );
    return () => { on = false; };
  }, [r, state, retry, incomplete]);

  const put = (at: number, next: Condition | Trigger | null) => {
    const list = next ? rows.map((x, i) => (i === at ? next : x)) : rows.filter((_, i) => i !== at);
    split(list);
  };
  // One event at most: a second one replaces the first.
  const split = (list: (Condition | Trigger)[]) =>
    edit({
      trigger: (list.findLast((x) => isTrigger(x.type)) as Trigger | undefined) ?? null,
      conditions: list.filter((x) => !isTrigger(x.type)) as Condition[],
    });

  const save = async () => {
    setTried(true);
    if (!test || test.problem || incomplete) return focusSoon("[role=dialog] [data-invalid], [role=dialog] [aria-invalid=true]");
    setBusy(true);
    const { rules } = get().library;
    const ok = await setRules(r.id ? rules.map((x) => (x.id === r.id ? r : x)) : [...rules, r]);
    setBusy(false);
    if (ok) setOpen(false);
  };
  const blind = !detection && rows.some(needsDetection);
  const { problems } = t.automations;
  const problem = rows.some(empty) ? problems.incomplete : test?.problem ? (problems[test.problem] ?? problems.incomplete) : null;

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      onClosed={onClosed}
      dirty={JSON.stringify(r) !== JSON.stringify(rule)}
      title={rule.id ? t.workshop.editSwitch : t.workshop.newSwitch}
      className="max-w-2xl"
      footer={
        <>
          <div role="status" className="me-auto flex min-w-0 items-center gap-1.5 text-sm">
            {tried && problem ? (
              <Problem>{problem}</Problem>
            ) : incomplete ? prompt : testError ? (
              <Button variant="quiet" onClick={() => setRetry((n) => n + 1)}>{t.workshop.testFailed} {t.common.retry}</Button>
            ) : !test ? t.workshop.testing : (
              problem ?? (
                <>
                  {test.matches ? <CheckCircleIcon weight="fill" className="size-4" /> : <CircleIcon className="size-4 text-ink-2" />}
                  {test.matches ? t.automations.testYes : t.automations.testNo}
                </>
              )
            )}
          </div>
          <Button variant="quiet" disabled={incomplete || !test || !!problem} onClick={() => setRetry((n) => n + 1)}>{t.workshop.retest}</Button>
          <Button variant="quiet" onClick={() => setOpen(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={shortRotation || (!incomplete && !test)} onClick={save}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <Part title={t.automations.when}>
        <div className="grid gap-[3px]">
          {rows.map((c, i) => {
            const at = i - (r.trigger ? 1 : 0);
            const yes = !incomplete && !problem && at >= 0 ? test?.conditions[at] : undefined;
            return (
              <div key={i} data-condition="" className="flex min-h-11 items-center gap-2 rounded-md bg-room p-3 tight:flex-wrap">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 tight:basis-full">
                  <Select
                    label={t.automations.when}
                    value={c.type}
                    onChange={(type) => put(i, blank(type))}
                    options={[...CONDITIONS, ...TRIGGERS].map((type) => ({ value: type, label: isTrigger(type) ? t.automations.trigger[type] : t.automations.condition[type] }))}
                  />
                  <Fields value={c} problem={tried ? empty(c) : null} onChange={(next) => put(i, next)} />
                </div>
                <span className="flex h-7 items-center gap-1 text-xs whitespace-nowrap text-ink-2">
                  {isTrigger(c.type) ? t.automations.once : yes !== undefined && (yes ? t.automations.trueNow : t.automations.falseNow)}
                  <IconButton
                    label={t.workshop.removeWhen}
                    onClick={() => {
                      put(i, null);
                      focusSoon(() => document.querySelectorAll("[data-condition]")[Math.min(i, rows.length - 2)]?.querySelector("button") ?? document.getElementById("add-condition"));
                    }}
                  >
                    <XIcon />
                  </IconButton>
                </span>
              </div>
            );
          })}
          {!rows.length && <p className="bg-room px-3 py-2.5 text-ink-2">{t.automations.always}</p>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Menu
            trigger={
              <Button id="add-condition" variant="quiet" className="-ms-2">
                <PlusIcon />
                {t.workshop.also}
              </Button>
            }
            entries={[
              ...CONDITIONS.map((type) => ({ label: t.automations.condition[type], onClick: () => split([...rows, blank(type)]) })),
              "line" as const,
              { heading: t.automations.once },
              ...TRIGGERS.map((type) => ({ label: t.automations.trigger[type], onClick: () => split([...rows, blank(type)]) })),
            ]}
          />
          {r.conditions.length > 1 && (
            <Segmented
              label={t.automations.when}
              value={r.join}
              onChange={(join) => edit({ join })}
              options={[
                { value: "all", label: t.automations.joinAll },
                { value: "any", label: t.automations.joinAny },
              ]}
              className="ms-auto"
            />
          )}
        </div>
        {blind && (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <p className="text-ink-2">{t.automations.needsDetection}</p>
            <Button onClick={() => setDetection(true)}>{t.automations.turnOnDetection}</Button>
          </div>
        )}
      </Part>
      <Part title={t.automations.then}>
        <ActionEditor action={r.action} missing={tried && r.action.type === "activate" && !r.action.profile ? (t.automations.problems.noProfile ?? null) : null} onChange={(action) => edit({ action })} />
      </Part>
      <details className="mb-4">
        <summary className="mb-2 cursor-pointer text-md font-semibold">{t.automations.timing}</summary>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 tight:grid-cols-1">
          <span className="grid gap-1 text-sm font-medium text-ink-2">
            {t.automations.delay}
            <NumberInput label={t.automations.delay} value={r.delayS} max={3600} unit={t.common.secondsUnit} onChange={(delayS) => edit({ delayS })} />
          </span>
          <span className="grid gap-1 text-sm font-medium text-ink-2">
            {t.automations.cooldown}
            <NumberInput label={t.automations.cooldown} value={r.cooldownS} max={86_400} unit={t.common.secondsUnit} onChange={(cooldownS) => edit({ cooldownS })} />
          </span>
        </div>
      </details>
      <Part title={t.automations.ruleName}>
        <Input aria-label={t.automations.ruleName} dir="auto" maxLength={64} placeholder={t.automations.ruleNamePlaceholder} value={r.name} onChange={(e) => edit({ name: e.target.value })} />
      </Part>
    </Dialog>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mb-5 last:mb-0">
    <h3 className="wide mb-2 text-lg font-bold">{title}</h3>
    {children}
  </section>
);

/** A custom app has to be in the user's list, because that is where its keys are kept. */
function remember(app: AppChoice) {
  const { apps } = get().library;
  if (!app.keys.length || apps.some((a) => a.id === app.id)) return;
  void setApps([...apps, { ...app, profile: null, ignored: false, privacy: { hideName: false, hideDetails: false } }]);
}

function Fields({ value: c, problem, onChange }: { value: Condition | Trigger; problem: string | null; onChange: (next: Condition | Trigger) => void }) {
  const a = t.automations;
  const id = useId();
  const wrong = { "aria-invalid": !!problem || undefined, "aria-describedby": problem ? id : undefined };
  const message = problem && <Problem id={id}>{problem}</Problem>;
  switch (c.type) {
    case "appActive":
    case "appRunning":
    case "appOpened":
    case "appClosed":
      return (
        <>
          <AppPicker
            onPick={(app) => {
              remember(app);
              onChange({ ...c, app: app.id });
            }}
            trigger={
              <Button {...wrong} className={cn("max-w-full", !c.app && "text-ink-3")}>
                <span dir="auto" className="truncate">
                  {c.app ? appName(c.app) : a.pickApp}
                </span>
              </Button>
            }
          />
          {message}
        </>
      );
    case "timeBetween":
      return (
        <>
          <Time label={a.from} value={c.from} onChange={(from) => onChange({ ...c, from })} />
          <span className="text-ink-2">{a.to.toLocaleLowerCase()}</span>
          <Time label={a.to} value={c.to} onChange={(to) => onChange({ ...c, to })} />
          <Days value={c.days} onChange={(days) => onChange({ ...c, days })} />
        </>
      );
    case "atTime":
      return (
        <>
          <Time label={a.at} value={c.minute} onChange={(minute) => onChange({ ...c, minute })} />
          <Days value={c.days} onChange={(days) => onChange({ ...c, days })} />
        </>
      );
    case "idleFor":
      return <NumberInput label={a.awayFor} value={c.minutes} min={1} max={1440} unit={t.common.minutesUnit} onChange={(minutes) => onChange({ ...c, minutes })} />;
    case "siteActive":
      return (
        <>
          <Input
            {...wrong}
            aria-label={a.site}
            className="w-48"
            placeholder={t.settings.integrations.sitePlaceholder}
            value={c.site}
            onChange={(e) => onChange({ ...c, site: e.target.value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") })}
          />
          {message}
        </>
      );
    default:
      return null;
  }
}

function Time({ label, value, onChange }: { label: string; value: number; onChange: (minute: number) => void }) {
  return (
    <Input
      type="time"
      aria-label={label}
      className="nums w-24"
      value={minuteToText(value)}
      onChange={(e) => {
        const minute = textToMinute(e.target.value);
        if (minute !== null) onChange(minute);
      }}
    />
  );
}

function Days({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  return (
    <span role="group" aria-label={t.automations.days} className="flex flex-wrap gap-0.5">
      {t.automations.dayNames.map((name, i) => {
        const on = (value & (1 << i)) !== 0;
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            title={t.automations.dayLong[i]}
            // At least one day stays on.
            onClick={() => onChange(value ^ (1 << i) || value)}
            className="min-h-8 min-w-8 rounded-full bg-well px-1 text-xs font-medium text-ink-2 hover:text-ink aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-glass"
          >
            {name}
          </button>
        );
      })}
    </span>
  );
}

function ActionEditor({ action, missing, onChange }: { action: Action; missing: string | null; onChange: (a: Action) => void }) {
  const profiles = useModel((m) => m.library.profiles);
  const start = (type: Action["type"]) => {
    const first = action.type === "activate" ? action.profile : action.type === "rotate" ? (action.profiles[0] ?? "") : "";
    if (type === "activate") onChange({ type, profile: first });
    else if (type === "rotate") onChange({ type, profiles: first ? [first] : [], minutes: 15, order: "sequential" });
    else onChange({ type });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-room p-3">
      <Select label={t.automations.then} value={action.type} onChange={start} options={ACTIONS.map((value) => ({ value, label: t.automations.action[value] }))} />
      {action.type === "activate" && (
        <>
          <ProfileSelect
            label={t.automations.profile}
            placeholder={t.automations.pickProfile}
            invalid={!!missing}
            describedBy={missing ? "rule-profile-problem" : undefined}
            value={action.profile}
            onChange={(id) => onChange({ ...action, profile: id ?? "" })}
          />
          {missing && <Problem id="rule-profile-problem">{missing}</Problem>}
        </>
      )}
      {action.type === "rotate" && (
        <>
          <span className="text-sm text-ink-2">{t.automations.every.toLocaleLowerCase()}</span>
          <NumberInput label={t.automations.every} value={action.minutes} min={1} max={1440} unit={t.common.minutesUnit} onChange={(minutes) => onChange({ ...action, minutes })} />
          <Select
            label={t.automations.order}
            value={action.order}
            onChange={(order) => onChange({ ...action, order })}
            options={(["sequential", "random"] as const).map((value) => ({ value, label: t.automations.orders[value] }))}
            className="ms-auto"
          />
          <ul className="flex w-full flex-wrap gap-1.5 pt-1">
            {action.profiles.map((id, i) => (
              <li key={id} data-turn="" className="flex h-7 max-w-full items-center gap-1 rounded-md bg-key ps-2.5 text-sm font-semibold">
                <span dir="auto" className="truncate">
                  {profiles.find((p) => p.id === id)?.name}
                </span>
                <IconButton
                  label={`${t.common.remove}: ${profiles.find((p) => p.id === id)?.name}`}
                  onClick={() => {
                    onChange({ ...action, profiles: action.profiles.filter((_, j) => j !== i) });
                    focusSoon(() => document.querySelectorAll("[data-turn] button")[Math.min(i, action.profiles.length - 2)] ?? document.getElementById("add-turn"));
                  }}
                >
                  <XIcon />
                </IconButton>
              </li>
            ))}
            {profiles.length > action.profiles.length && (
              <li>
                <Menu
                  trigger={
                    <Button id="add-turn" variant="quiet">
                      <PlusIcon />
                      {t.automations.addProfile}
                    </Button>
                  }
                  entries={profiles.filter((p) => !action.profiles.includes(p.id)).map((p) => ({ label: p.name, onClick: () => onChange({ ...action, profiles: [...action.profiles, p.id] }) }))}
                />
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}
