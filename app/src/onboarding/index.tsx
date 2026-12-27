import { CheckIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ProfilePicture } from "@/art";
import { Sample } from "@/studio/sample";
import { edit } from "@/engine/draft";
import { call, changeSettings, get, useModel } from "@/engine/store";
import { artOrigin, carryArt, useSlide } from "@/lib/motion";
import { t } from "@/i18n";
import { AppIdField, AppIdSteps, useAppIdInput } from "@/settings";
import { holdTemplate } from "@/studio/preview";
import { addTemplate, example } from "@/templates/apply";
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
  const start: Progress = { at: 0, picked: ["gaming"], startup: false, detection: false };
  try {
    return { ...start, ...JSON.parse(localStorage.getItem(KEPT) ?? "{}") };
  } catch {
    return start;
  }
}

export function Onboarding() {
  const builtIn = useModel((m) => m.state.builtInApp);
  const can = useModel((m) => m.state.capabilities);
  const input = useAppIdInput();
  const appId = input.saved;
  const [{ at, picked, startup, detection }, setProgress] = useState(kept);
  const put = (change: Partial<Progress>) => setProgress((p) => ({ ...p, ...change }));
  useEffect(() => void localStorage.setItem(KEPT, JSON.stringify({ at, picked, startup, detection })), [at, picked, startup, detection]);
  const [busy, setBusy] = useState(false);
  const connect = !builtIn && at === 1;
  const sliding = useSlide(Number(connect));
  const connection = useModel((m) => m.state.connection);
  const invalid = !!input.id && !input.good;
  const account = connection.type === "connected" && appId
    ? t.connection.connectedAs(connection.user.global_name || connection.user.username) : null;
  const variables = useModel((m) => m.variables);
  const chosen = starter(picked[0] ?? "gaming");
  const preview = useMemo(() => chosen && example(chosen, variables, appId), [chosen, variables, appId]);
  const made = useRef(new Map<string, string>());
  const o = t.onboarding;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [at]);

  const finish = async (skip = false) => {
    setBusy(true);
    let failed = false;
    const ok = await attempt(async () => {
      if (!skip) {
        let first: string | undefined;
        for (const id of picked) {
          const x = starter(id);
          if (!x) continue;
          if (!made.current.has(id)) {
            const p = await addTemplate(x, false);
            if (!p) {
              failed = true;
              return;
            }
            made.current.set(id, p.id);
          }
          first ??= made.current.get(id);
        }
        if (first) {
          if (preview) holdTemplate(first, preview);
          carryArt(first, artOrigin(".starter .work-sample"));
          edit(first);
        }
        if (startup) await call("setStartup", { on: true });
      }
      const { settings } = get();
      await changeSettings({ onboarded: true, detection: { ...settings.detection, enabled: !skip && !!can.foreground && detection } });
    });
    if (ok && !failed) localStorage.removeItem(KEPT);
    else setBusy(false);
  };

  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)_auto]">
      <div key={String(connect)} ref={sliding} className="overflow-y-auto">
        {connect ? (
          <div className="starter">
            <section className="grid min-w-0 max-w-[460px] gap-4 py-5 low:gap-3">
              <header>
                <p className="text-sm text-ink-2">{o.step(2, 2)}</p>
                <h1 ref={heading} tabIndex={-1}>{o.appTitle}</h1>
                {!appId && <p className="mt-1 text-ink-2">{o.appText}</p>}
                {invalid && account && <p role="status" className="mt-1 text-sm text-ink-2"><bdi>{account}</bdi></p>}
              </header>
              <details open={!appId}>
                <summary className="mb-2 cursor-pointer font-semibold">{t.settings.discord.how}</summary>
                <AppIdSteps next={!appId} />
              </details>
              <AppIdField input={input} confirm />
            </section>
            {preview && chosen && (
              <figure className="min-w-0">
                <Sample activity={preview} artwork={chosen.icon} />
                <figcaption className="mt-3 text-center font-medium text-ink-2 wrap-anywhere">
                  {t.workshop.readyToEdit(chosen.name)}
                </figcaption>
              </figure>
            )}
          </div>
        ) : (
          <div className="starter">
            <section className="grid min-w-0 content-center gap-4 py-5 low:gap-2">
              <header>
                {!builtIn && <p className="text-sm text-ink-2">{o.step(1, 2)}</p>}
                <h1 ref={heading} tabIndex={-1}>{t.workshop.starters}</h1>
                <p className="mt-1 max-w-[50ch] text-ink-2">{t.workshop.starterHint}</p>
              </header>
              <div className="starter-list">
                {STARTERS.map((id) => {
                  const x = starter(id);
                  if (!x) return null;
                  const on = picked.includes(id);
                  return (
                    <button key={id} type="button" aria-pressed={on} disabled={busy}
                      onClick={() => put({ picked: on ? picked.filter((p) => p !== id) : [id, ...picked] })}>
                      <span className="shelf-art"><ProfilePicture icon={x.icon} color={TILES[x.category]} /></span>
                      <b className="truncate">{x.name}</b>
                      {on && <CheckIcon aria-hidden weight="bold" />}
                    </button>
                  );
                })}
              </div>
              <details>
                <summary className="cursor-pointer text-md font-semibold">{o.howTitle}</summary>
                <SwitchRow label={o.detection} hint={can.foreground ? o.detectionHint : t.apps.unsupported} disabled={!can.foreground || busy}
                  checked={detection} onChange={(detection) => put({ detection })} />
                <SwitchRow label={t.settings.general.startup} hint={t.settings.general.startupHint} disabled={busy}
                  checked={startup} onChange={(startup) => put({ startup })} />
              </details>
            </section>
            {preview && chosen && <Sample key={chosen.id} activity={preview} artwork={chosen.icon} />}
          </div>
        )}
      </div>
      <footer className="flex flex-wrap items-center gap-2 bg-panel px-6 py-3 tight:px-4 low:py-2">
        <Button variant="quiet" disabled={busy} className="me-auto" onClick={() => connect ? put({ at: 0 }) : finish(true)}>
          {connect ? t.common.back : o.skip}
        </Button>
        {connect && !invalid && account && (
          <span role="status" className="flex min-w-0 max-w-full items-center gap-1.5 text-sm font-semibold">
            <CheckIcon aria-hidden weight="bold" className="shrink-0 text-act" />
            <bdi className="truncate">{account}</bdi>
          </span>
        )}
        <Button variant={connect && (!appId || invalid) ? "normal" : "primary"} size="lg" busy={busy} disabled={!connect && !picked.length}
          onClick={() => connect || builtIn ? finish() : put({ at: 1 })}>
          {connect && invalid ? o.withoutConnection : connect && !appId ? o.later : builtIn || connect ? o.finish : t.common.next}
        </Button>
      </footer>
    </div>
  );
}
