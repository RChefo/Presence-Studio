import { CheckIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Art, Mark, ProfilePicture } from "@/art";
import { edit } from "@/engine/draft";
import { call, changeSettings, get, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { AppIdField, AppIdSteps } from "@/settings";
import { addTemplate } from "@/templates/apply";
import { STARTERS, starter } from "@/templates/catalogue";
import { TILES } from "@/templates/format";
import { Button } from "@/ui/button";
import { SwitchRow } from "@/ui/switch";
import { attempt } from "@/ui/toast";

/** Where the user was, so that closing the window half way loses nothing. */
const KEPT = "first-run";
interface Progress {
  at: number;
  picked: string[];
  startup: boolean;
  detection: boolean;
}
function kept(): Progress {
  const start: Progress = { at: -1, picked: [], startup: false, detection: false };
  try {
    return { ...start, ...JSON.parse(localStorage.getItem(KEPT) ?? "{}") };
  } catch {
    return start;
  }
}

/** The first run: connect, pick what you do, decide how it runs. Each step can be skipped. */
export function Onboarding() {
  const builtIn = useModel((m) => m.state.builtInApp);
  const can = useModel((m) => m.state.capabilities);
  const appId = useModel((m) => m.settings.appId);
  const steps = builtIn ? (["pick", "how"] as const) : (["app", "pick", "how"] as const);
  const [{ at, picked, startup, detection }, setProgress] = useState(kept);
  const put = (change: Partial<Progress>) => setProgress((p) => ({ ...p, ...change }));
  useEffect(() => void localStorage.setItem(KEPT, JSON.stringify({ at, picked, startup, detection })), [at, picked, startup, detection]);
  const [busy, setBusy] = useState(false);
  const step = steps[at];
  const o = t.onboarding;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [at]);

  const finish = async (skip = false) => {
    setBusy(true);
    const ok = await attempt(async () => {
      if (!skip) {
        let first: string | undefined;
        for (const id of STARTERS.filter((s) => picked.includes(s))) {
          const x = starter(id);
          const p = x && (await addTemplate(x, false));
          first ??= p?.id;
        }
        if (first) edit(first);
        if (startup) await call("setStartup", { on: true });
      }
      const { settings } = get();
      await changeSettings({ onboarded: true, detection: { ...settings.detection, enabled: !skip && detection } });
    });
    if (ok) localStorage.removeItem(KEPT);
    else setBusy(false);
  };

  if (!step)
    return (
      <div className="grid h-full grid-cols-2 tight:grid-cols-1 flow:overflow-y-auto">
        <div className="grid content-center justify-items-start gap-4 px-14 narrow:px-10 tight:px-6 tight:py-6 low:gap-3">
          <Mark className="size-14" />
          <h1 ref={heading} tabIndex={-1} className="wide text-[34px] leading-[1.1] font-bold tracking-[-0.02em] outline-none">
            {t.app}
          </h1>
          <p className="max-w-[34ch] text-lg text-ink-2">{o.lead}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="primary" size="lg" onClick={() => put({ at: 0 })}>
              {o.start}
            </Button>
            <Button variant="quiet" size="lg" onClick={() => finish(true)}>
              {o.skip}
            </Button>
          </div>
        </div>
        <div aria-hidden className="grid place-content-center overflow-hidden bg-panel tight:hidden">
          <div className="grid aspect-square w-[calc(max(50vw,100vh)/var(--zoom))] grid-cols-3 grid-rows-3">
            {(["coding", "music", "studying", "gaming", "designing", "reading", "watching", "working", "streaming"] as const).map((n) => (
              <Art key={n} name={n} />
            ))}
          </div>
        </div>
      </div>
    );

  const last = at === steps.length - 1;
  // Getting an ID is what this step is for, so going on without one is the weaker choice.
  const needsId = step === "app" && !appId;
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]">
      <div key={at} className="overflow-y-auto">
        <div className="mx-auto grid max-w-2xl gap-5 px-6 pt-10 pb-8 short:pt-5 tight:px-4 low:pt-3 low:pb-4">
          <header>
            <p className="nums text-sm text-ink-2">{o.step(at + 1, steps.length)}</p>
            <h1 ref={heading} tabIndex={-1} className="wide text-xl font-bold tracking-[-0.01em] outline-none">
              {step === "app" ? o.appTitle : step === "pick" ? o.pickTitle : o.howTitle}
            </h1>
            <p className="mt-1 max-w-[60ch] text-ink-2">{step === "app" ? o.appText : step === "pick" ? o.pickText : o.howText}</p>
          </header>
          {step === "app" && (
            <>
              <AppIdSteps next={needsId} />
              <AppIdField confirm />
            </>
          )}
          {step === "pick" && <Pick picked={picked} onChange={(picked) => put({ picked })} />}
          {step === "how" && (
            <div className="divide-y divide-rule">
              <SwitchRow label={o.detection} hint={can.foreground ? o.detectionHint : t.apps.unsupported} disabled={!can.foreground} checked={detection} onChange={(detection) => put({ detection })} />
              <SwitchRow label={t.settings.general.startup} hint={t.settings.general.startupHint} checked={startup} onChange={(startup) => put({ startup })} />
            </div>
          )}
        </div>
      </div>
      <footer className="flex items-center gap-2 bg-panel px-6 py-3 tight:px-4 low:py-2">
        <Button variant="quiet" size="lg" className="me-auto" onClick={() => put({ at: at - 1 })}>
          {t.common.back}
        </Button>
        <Button variant={needsId ? "normal" : "primary"} size="lg" busy={busy} onClick={() => (last ? finish() : put({ at: at + 1 }))}>
          {last ? o.finish : needsId ? o.later : t.common.next}
        </Button>
      </footer>
    </div>
  );
}

function Pick({ picked, onChange }: { picked: string[]; onChange: (ids: string[]) => void }): ReactNode {
  return (
    <div className="grid grid-cols-5 gap-3 tight:grid-cols-[repeat(auto-fill,minmax(104px,1fr))]">
      {STARTERS.map((id) => {
        const x = starter(id)!;
        const on = picked.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? picked.filter((p) => p !== id) : [...picked, id])}
            className="relative rounded-md bg-key text-start font-semibold shadow-[0_3px_0_var(--key-lo)] outline-offset-0 hover:bg-key-hi aria-pressed:shadow-[0_3px_0_var(--key-lo),0_0_0_2px_var(--ink)]"
          >
            <span className="block aspect-square overflow-hidden rounded-t-md">
              <ProfilePicture icon={x.icon} color={TILES[x.category]} />
            </span>
            <span className="block truncate px-2.5 py-1.5">{x.name}</span>
            {on && (
              <span aria-hidden className="absolute end-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-ink text-glass">
                <CheckIcon weight="bold" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
