import type { Settings as Values } from "@bindings/Settings";
import type { Var } from "@bindings/Var";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { ArrowLeftIcon, ArrowSquareOutIcon, ArrowsClockwiseIcon, CaretDownIcon, DatabaseIcon, DiscordLogoIcon, GearIcon, InfoIcon, PlugsConnectedIcon, ShieldCheckIcon, CheckIcon, XIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSlide } from "@/lib/motion";
import { Art, Mark } from "@/art";
import { chooseImport, exportEverything, importLibrary } from "@/profiles/files";
import { resetDrafts } from "@/engine/draft";
import { applyAppearance, call, changeSettings, get, go, set, useModel } from "@/engine/store";
import { locales, t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon, keepFocus } from "@/lib/focus";
import { discordApp, openDataFolder, openLink } from "@/lib/native";
import { SITE } from "@/lib/site";
import { SIZES } from "@/lib/size";
import { allowAssets, rememberAppName, useAppName } from "@/discord/app";
import { ConnectionAction, useConnectionText } from "@/studio/connection";
import { holdText, holds } from "@/studio/live";
import { readPictures } from "@/lib/pictures";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { IconButton } from "@/ui/icon-button";
import { Hint, Input, Problem } from "@/ui/input";
import { ProfileSelect } from "@/ui/profile-select";
import { Segmented } from "@/ui/segmented";
import { Select } from "@/ui/select";
import { Group, SettingRow } from "@/ui/setting";
import { SwitchRow } from "@/ui/switch";
import { attempt, say } from "@/ui/toast";
import { useVariables, variableHint } from "@/ui/variable-input";
import { report } from "./report";
import { Updates } from "./updates";
import { PictureSettings } from "./pictures";

export const REPOSITORY = "https://github.com/RChefo/Presence-Studio";
const SECTIONS = ["general", "discord", "privacy", "integrations", "updates", "data", "about"] as const;
type Section = (typeof SECTIONS)[number];

const PARTS: Record<Section, () => ReactNode> = {
  general: () => <General />,
  discord: () => <Discord />,
  privacy: () => <Privacy />,
  integrations: () => <Integrations />,
  updates: () => <Updates />,
  data: () => <Data />,
  about: () => <About />,
};

export const change = (values: Partial<Values>) => void attempt(() => changeSettings(values), t.settings.notSaved);

const sectionIcons = {
  general: GearIcon, discord: DiscordLogoIcon, privacy: ShieldCheckIcon, integrations: PlugsConnectedIcon,
  updates: ArrowsClockwiseIcon, data: DatabaseIcon, about: InfoIcon,
};

export function Settings() {
  const wanted = useModel((m) => m.section);
  const section = (SECTIONS as readonly string[]).includes(wanted) ? (wanted as Section) : "general";
  const update = useModel((m) => !!m.state.update);
  const box = useRef<HTMLDivElement>(null);
  const sliding = useSlide(SECTIONS.indexOf(section), "y");
  useLayoutEffect(() => void box.current?.scrollTo(0, 0), [section]);
  return (
    <div ref={box} className="relative h-full overflow-y-auto">
      <div className="prefs">
        <nav aria-label={t.settings.title}>
          <Button variant="quiet" className="mb-3 tight:mb-0" onClick={() => go("studio")}>
            <ArrowLeftIcon className="rtl:-scale-x-100" />{t.nav.studio}
          </Button>
          {SECTIONS.map((s) => {
            const Icon = sectionIcons[s];
            return (
              <button className="prefs-link" key={s} type="button" aria-current={s === section ? "page" : undefined} onClick={() => go("settings", s)}>
                <Icon aria-hidden size={19} weight={s === section ? "fill" : "regular"} />
                {t.settings.sections[s]}
                {s === "updates" && update && <span aria-hidden data-mark="" className="ms-auto size-2 rounded-full bg-act" />}
              </button>
            );
          })}
          <Select className="hidden tight:inline-flex" label={t.settings.title} value={section} onChange={(s) => go("settings", s)}
            options={SECTIONS.map((value) => ({ value, label: t.settings.sections[value] }))} />
        </nav>
        <div className="min-w-0 pb-8" key={section} ref={sliding}>
          <h1 tabIndex={-1} className="mb-5">{t.settings.sections[section]}</h1>
          {PARTS[section]()}
        </div>
      </div>
    </div>
  );
}

const ACCENTS: Record<string, string> = { amber: "#ffa31a", green: "#58d68a", sky: "#5cc8f5", coral: "#ff8a73", lime: "#c5e34f" };

function General() {
  const s = useModel((m) => m.settings);
  const [lessMotion, setLessMotion] = useState(() => localStorage.getItem("motion") === "reduce");
  const starts = useModel((m) => m.state.startsAtLogin);
  const g = t.settings.general;
  const name = s.appearance.accent;
  const languages = Object.entries(locales);
  const { textSize } = s.appearance;
  const sizes = SIZES.includes(textSize) ? SIZES : [...SIZES, textSize].sort((a, b) => a - b);
  return (
    <>
      <Group title={g.appearance}>
        <SettingRow label={g.textSize} hint={g.textSizeHint}>
          <Select
            label={g.textSize}
            value={String(textSize)}
            onChange={(v) => change({ appearance: { ...s.appearance, textSize: Number(v) } })}
            options={sizes.map((n) => ({ value: String(n), label: t.common.percent(n) }))}
          />
        </SettingRow>
        <SettingRow label={g.theme}>
          <Segmented
            label={g.theme}
            value={s.appearance.theme}
            onChange={(theme) => change({ appearance: { ...s.appearance, theme } })}
            options={(["system", "light", "dark"] as const).map((value) => ({ value, label: g.themes[value] }))}
            className="w-60"
          />
        </SettingRow>
        <SettingRow label={g.accent}>
          <RadioGroup
            aria-label={g.accent}
            className="flex gap-2"
            value={name in ACCENTS ? name : "amber"}
            onValueChange={(v) => change({ appearance: { ...s.appearance, accent: String(v) } })}
          >
            {Object.entries(ACCENTS).map(([value, color]) => (
              <Radio.Root
                key={value}
                value={value}
                aria-label={g.accents[value as keyof typeof g.accents]}
                title={g.accents[value as keyof typeof g.accents]}
                data-swatch=""
                className="grid size-8 place-items-center rounded-full text-[#1a1206]"
                style={{ background: color }}
              >
                <Radio.Indicator>
                  <CheckIcon weight="bold" className="size-4" />
                </Radio.Indicator>
              </Radio.Root>
            ))}
          </RadioGroup>
        </SettingRow>
        {languages.length > 1 && (
          <SettingRow label={g.language}>
            <Select
              label={g.language}
              value={s.appearance.language || "system"}
              onChange={async (language) => {
                await changeSettings({ appearance: { ...s.appearance, language: language === "system" ? "" : language } });
                location.reload();
              }}
              options={[{ value: "system", label: g.themes.system }, ...languages.map(([value, l]) => ({ value, label: l.name }))]}
            />
          </SettingRow>
        )}
        <SwitchRow
          label={g.motion}
          checked={lessMotion}
          onChange={(on) => {
            localStorage.setItem("motion", on ? "reduce" : "");
            document.documentElement.dataset.motion = on ? "reduce" : "";
            setLessMotion(on);
          }}
        />
      </Group>
      <Group title={t.onboarding.howTitle}>
        <SwitchRow label={g.startup} hint={g.startupHint} checked={starts} onChange={(on) => void attempt(() => call("setStartup", { on }), g.startupFailed)} />
        <SwitchRow label={g.background} hint={g.backgroundHint} checked={s.startup.background} onChange={(background) => change({ startup: { ...s.startup, background } })} />
        <SwitchRow label={g.restore} checked={s.startup.restoreLast} onChange={(restoreLast) => change({ startup: { ...s.startup, restoreLast } })} />
      </Group>
      <Group title={t.workshop.switching}>
        <SettingRow label={g.hold}>
          <Select
            label={g.hold}
            value={JSON.stringify(s.manualHold)}
            onChange={(v) => change({ manualHold: JSON.parse(v) })}
            options={holds(true).map((h) => ({ value: JSON.stringify(h), label: holdText(h) }))}
          />
        </SettingRow>
        <SettingRow label={g.fallback}>
          <ProfileSelect label={g.fallback} none={g.nothing} value={s.fallbackProfile} onChange={(fallbackProfile) => change({ fallbackProfile })} />
        </SettingRow>
      </Group>
    </>
  );
}

const validId = (value: string) => /^\d{17,20}$/.test(value);

/** Keep an incomplete edit local, even if Discord is still using a previously saved ID. */
export function useAppIdInput() {
  const saved = useModel((m) => m.settings.appId);
  const [typed, setTyped] = useState<string | null>(null);
  const id = typed ?? saved;
  const save = (value: string) => {
    const next = value.replace(/\D/g, "");
    setTyped(next);
    if ((!next || validId(next)) && next !== saved) change({ appId: next });
  };
  return { id, saved, good: validId(id), save };
}

export function AppIdField({ input, confirm }: {
  input: ReturnType<typeof useAppIdInput>;
  /** Say here when Discord accepts the ID. The settings show the connection above. */
  confirm?: boolean;
}) {
  const { id, saved, good, save } = input;
  const connection = useModel((m) => m.state.connection);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const name = useAppName(id);
  const check = async () => {
    setState("busy");
    try {
      const app = await discordApp(id, true);
      allowAssets(id);
      rememberAppName(id, app.name);
      setState("idle");
    } catch {
      setState("failed");
    }
  };
  // With large text the answer would be below the edge.
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirm && good) answer.current?.scrollIntoView({ block: "nearest" });
  }, [confirm, good, connection.type]);
  return (
    <div className="grid gap-1.5">
      <label htmlFor="app-id" className="font-medium">
        {t.settings.discord.appId}
      </label>
      <div className="discord-id flex max-w-md gap-2 tight:flex-wrap">
        <Input
          id="app-id"
          dir="ltr"
          inputMode="numeric"
          className="nums"
          placeholder={t.settings.discord.idDigits}
          value={id}
          aria-invalid={(!!id && !good) || undefined}
          aria-describedby="app-id-hint"
          onChange={(e) => { setState("idle"); save(e.target.value); }}
        />
        <Button disabled={!good} busy={state === "busy"} onClick={check}>
          {t.settings.discord.check}
        </Button>
      </div>
      <div id="app-id-hint" ref={answer} role="status">
        {id && !good ? (
          <Problem>{t.issues.badAppId}</Problem>
        ) : state === "failed" ? (
          <Problem>{t.settings.discord.checkFailed}</Problem>
        ) : connection.type === "appIdRefused" && good ? (
          <Problem>{t.connection.help.appIdRefused}</Problem>
        ) : confirm && good && id === saved && connection.type !== "noAppId" ? (
          <div className="text-sm">
            {connection.type !== "connected" && <p className="font-medium">{t.connection[connection.type]}</p>}
            {name && <p>{t.settings.discord.checked(name)}</p>}
            {connection.type !== "connected" && <p className="text-ink-2">{t.connection.help[connection.type]}</p>}
          </div>
        ) : name && good ? (
          <p className="text-sm">{t.settings.discord.checked(name)}</p>
        ) : (
          <Hint>{t.settings.discord.appIdHint}</Hint>
        )}
      </div>
    </div>
  );
}

/** `next` marks the button as what to do now. */
export function AppIdSteps({ next }: { next?: boolean }) {
  return (
    <div className="grid justify-items-start gap-2">
      <ol className="grid gap-3">
        {t.settings.discord.steps.map((step, i) => (
          <li key={step} className="grid grid-cols-[22px_minmax(0,1fr)] items-baseline">
            <span className="nums font-bold text-ink-3">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <Button variant={next ? "primary" : "normal"} size={next ? "lg" : "md"} onClick={() => openLink("https://discord.com/developers/applications")}>
        {t.images.openPortal}
        <ArrowSquareOutIcon />
      </Button>
    </div>
  );
}

function Discord() {
  const state = useModel((m) => m.state);
  const input = useAppIdInput();
  const about = useConnectionText();
  const d = t.settings.discord;
  const connected = about.type === "connected";
  const custom = state.builtInApp && !!input.saved;
  const own = (
    <div className="discord-fields">
      <AppIdField input={input} />
      <details open={!state.builtInApp && !input.saved}>
        <summary>{d.how}<CaretDownIcon aria-hidden /></summary>
        <AppIdSteps />
      </details>
    </div>
  );
  return (
    <div className="discord-settings">
      <section className="discord-connection">
        <h2 className="wide text-md font-bold">{d.status}</h2>
        <div className="discord-status">
          <div className="discord-identity">
            <span className="discord-mark" data-connected={connected || undefined} aria-hidden>
              {connected ? <CheckIcon weight="bold" /> : <DiscordLogoIcon weight="fill" />}
            </span>
            <div role="status" className="min-w-0">
              <p className="font-semibold">{about.title}</p>
              {connected && state.builtInApp && !custom && <Hint>{t.workshop.includedApp}</Hint>}
              {!connected && about.type !== "appIdRefused" && <Hint>{about.help}</Hint>}
            </div>
          </div>
          {about.type !== "noAppId" && about.type !== "appIdRefused" && <ConnectionAction />}
        </div>
        {custom && (
          <div className="discord-return">
            <p className="font-medium">{t.workshop.customApp}</p>
            <Button onClick={() => {
              input.save("");
              keepFocus("#own-app");
            }}>{d.useBuiltIn}</Button>
          </div>
        )}
      </section>
      {!state.builtInApp && own}
      <details>
        <summary>{d.nothingShows}<CaretDownIcon aria-hidden /></summary>
        <ul className="grid list-disc gap-2 ps-5">
          {d.nothingShowsSteps.map((x) => (
            <li key={x}><bdi>{x}</bdi></li>
          ))}
        </ul>
      </details>
      {state.builtInApp && (
        <details open={!!input.saved || undefined}>
          <summary id="own-app">{d.own}<CaretDownIcon aria-hidden /></summary>
          <div className="grid gap-4">
            <Hint>{t.workshop.customAppHint}</Hint>
            {own}
          </div>
        </details>
      )}
    </div>
  );
}

function Privacy() {
  const s = useModel((m) => m.settings);
  const can = useModel((m) => m.state.capabilities);
  const isPrivate = useModel((m) => m.state.private);
  const variables = useVariables();
  const p = t.settings.privacy;
  const i = t.settings.integrations;
  const [draft, setDraft] = useState<Partial<Record<Var, string>>>(s.fallbacks);
  return (
    <>
      <Group className="privacy-mode">
        <SwitchRow label={p.private} hint={p.privateHint} checked={isPrivate} onChange={(on) => void attempt(() => call("setPrivate", { on, minutes: null }))} />
      </Group>
      <Group title={t.workshop.reads}>
        <SwitchRow label={t.apps.detection} hint={t.workshop.readApps}
          disabled={!can.foreground && !can.launches && !s.detection.enabled}
          checked={s.detection.enabled} onChange={(enabled) => change({ detection: { ...s.detection, enabled } })} />
        {(["editor", "browser", "media"] as const).map((source) => (
          <SwitchRow key={source} label={i[source]}
            hint={source === "media" && !can.media ? i.mediaUnsupported : i[`${source}Hint`]}
            checked={s.integrations[source]} disabled={source === "media" && !can.media && !s.integrations.media}
            onChange={(on) => change({ integrations: { ...s.integrations, [source]: on } })} />
        ))}
        <SettingRow label={t.settings.sections.integrations} hint={t.workshop.sourceHint}>
          <Button onClick={() => go("settings", "integrations")}>{t.workshop.sources}</Button>
        </SettingRow>
      </Group>
      <section className="mb-6">
        <h2 className="wide mb-1.5 text-lg font-bold tracking-tight">{p.local}</h2>
        <ul className="grid max-w-[68ch] list-disc text-ink-2 gap-1 ps-5">
          {p.localPoints.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </section>
      <PictureSettings />
      <Group title={p.sensitive}>
        <p className="pb-2 text-sm text-ink-2">{p.sensitiveHint}</p>
        {variables
          .filter((v) => v.sensitive)
          .map((v) => (
            <SwitchRow
              key={v.name}
              label={t.vars.names[v.name]}
              hint={t.vars.example(v.example)}
              checked={s.allowed.includes(v.name)}
              onChange={(on) => change({ allowed: on ? [...s.allowed, v.name] : s.allowed.filter((x) => x !== v.name) })}
            />
          ))}
      </Group>
      <Group title={p.fallbacks}>
        <p className="pb-2 text-sm text-ink-2">{t.workshop.fallbacks}</p>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 pt-3 tight:grid-cols-1">
          {variables
            .filter((v) => v.source !== "builtin")
            .map((v) => (
              <label key={v.name} className="grid min-w-0 content-end gap-1 text-sm">
                <span className="font-semibold text-ink-2">{t.vars.names[v.name]}</span>
                <Input
                  dir="auto"
                  maxLength={64}
                  placeholder={variableHint({ ...v, value: undefined, off: false })}
                  value={draft[v.name] ?? ""}
                  onChange={(e) => setDraft({ ...draft, [v.name]: e.target.value })}
                  onBlur={() => {
                    const fallbacks = Object.fromEntries(Object.entries(draft).filter(([, x]) => x?.trim()));
                    if (JSON.stringify(fallbacks) !== JSON.stringify(s.fallbacks)) change({ fallbacks });
                  }}
                />
              </label>
            ))}
        </div>
      </Group>

    </>
  );
}

function SourceTitle({ art, label }: { art: "coding" | "music" | "streaming"; label: string }) {
  return (
    <span className="source-title">
      <Art name={art} className="size-9 rounded-sm" />
      {label}
    </span>
  );
}

function Integrations() {
  const { integrations } = useModel((m) => m.settings);
  const sources = useModel((m) => m.state.sources);
  const can = useModel((m) => m.state.capabilities);
  const [site, setSite] = useState("");
  const [bad, setBad] = useState(false);
  const i = t.settings.integrations;
  const put = (x: Partial<typeof integrations>) => change({ integrations: { ...integrations, ...x } });
  const status = (kind: "editor" | "browser") => {
    const names = [...new Set(sources.filter((s) => s.kind === kind).map((s) => s.name))];
    return names.length ? i.connected(names.join(", ")) : i.notConnected;
  };
  const sites = Object.entries(integrations.sites);
  const help = (path: string) => (
    <Button variant="quiet" className="mt-1 -ms-2.5" onClick={() => openLink(`${REPOSITORY}/blob/main/${path}`)}>
      {i.openFolder}
      <ArrowSquareOutIcon />
    </Button>
  );
  const add = () => {
    const name = site.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    if (!SITE.test(name)) return setBad(true);
    setSite("");
    put({ sites: { ...integrations.sites, [name]: true } });
  };
  return (
    <Group>
      <SwitchRow label={<SourceTitle art="coding" label={i.editor} />} hint={i.editorHint} checked={integrations.editor} onChange={(editor) => put({ editor })}>
        <p className="mt-1 text-sm font-medium">{status("editor")}</p>
        {help("extensions/vscode/README.md")}
      </SwitchRow>
      <SwitchRow label={<SourceTitle art="music" label={i.media} />} hint={can.media ? i.mediaHint : i.mediaUnsupported} disabled={!can.media && !integrations.media} checked={integrations.media} onChange={(media) => put({ media })} />
      {integrations.media && <SwitchRow label={i.mediaBrowsers} hint={i.mediaBrowsersHint} checked={integrations.mediaFromBrowsers} onChange={(mediaFromBrowsers) => put({ mediaFromBrowsers })} />}
      <SwitchRow label={<SourceTitle art="streaming" label={i.browser} />} hint={i.browserHint} checked={integrations.browser} onChange={(browser) => put({ browser })}>
        <p className="mt-1 text-sm font-medium">{status("browser")}</p>
        {help("extensions/browser/README.md")}
        {integrations.browser && (
          <div className="mt-3 max-w-md">
            <h2 className="font-medium">{i.sites}</h2>
            <Hint className="mb-2">{i.sitesHint}</Hint>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <Input
                id="new-site"
                aria-label={i.sites}
                placeholder={i.sitePlaceholder}
                value={site}
                aria-invalid={bad || undefined}
                aria-describedby={bad ? "new-site-problem" : undefined}
                onChange={(e) => {
                  setSite(e.target.value);
                  setBad(false);
                }}
              />
              <Button type="submit">{i.siteAdd}</Button>
            </form>
            {bad && <Problem id="new-site-problem">{i.siteInvalid}</Problem>}
            <ul className="mt-2">
              {sites.map(([name, on]) => (
                <li key={name} className="flex items-center gap-2 py-0.5">
                  <label className="me-auto flex items-center gap-2">
                    <input type="checkbox" checked={on} onChange={(e) => put({ sites: { ...integrations.sites, [name]: e.target.checked } })} className="size-4 accent-(--ink)" />
                    <span className={cn(!on && "text-ink-3")}>{name}</span>
                  </label>
                  <IconButton
                    label={`${t.common.remove}: ${name}`}
                    onClick={() => {
                      const { [name]: _, ...rest } = integrations.sites;
                      put({ sites: rest });
                      focusSoon("#new-site");
                    }}
                  >
                    <XIcon />
                  </IconButton>
                </li>
              ))}
            </ul>
          </div>
        )}
      </SwitchRow>
    </Group>
  );
}

function Data() {
  const d = t.settings.data;
  const [file, setFile] = useState<Awaited<ReturnType<typeof chooseImport>>>(null);
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState(false);
  const bring = async (replace: boolean) => {
    setChoosing(false);
    if (file) await importLibrary(file, replace);
  };
  return (
    <>
      <Group>
        <SettingRow label={d.where}>
          <Button onClick={() => attempt(openDataFolder)}>{d.open}</Button>
        </SettingRow>
        <SettingRow label={d.export} hint={d.exportHint}>
          <Button onClick={exportEverything}>{t.profiles.export}</Button>
        </SettingRow>
        <SettingRow label={d.import}>
          <Button
            onClick={async () => {
              const chosen = await chooseImport();
              if (!chosen) return;
              setFile(chosen);
              setChoosing(true);
            }}
          >
            {d.import}
          </Button>
        </SettingRow>
        <SettingRow label={d.diagnostics} hint={d.diagnosticsHint}>
          <Button
            onClick={() =>
              attempt(async () => {
                await navigator.clipboard.writeText(report(get()));
                say(d.diagnosticsCopied);
              })
            }
          >
            {d.copy}
          </Button>
        </SettingRow>
        <SettingRow label={d.erase} hint={d.eraseHint}>
          <Button className="text-bad" onClick={() => setAsking(true)}>
            {d.erase}
          </Button>
        </SettingRow>
      </Group>
      <Dialog
        open={choosing}
        onClose={() => setChoosing(false)}
        title={d.import}
        description={file && d.importQuestion(file.profiles.length)}
        footer={
          <>
            <Button onClick={() => bring(true)}>{d.importReplace}</Button>
            <Button variant="primary" data-first="" onClick={() => bring(false)}>
              {d.importAdd}
            </Button>
          </>
        }
      >
        <ul className="grid list-disc gap-1 ps-5 text-sm text-ink-2">
          <li>{d.importAddHint}</li>
          <li>{d.importReplaceHint}</li>
        </ul>
      </Dialog>
      <Dialog
        alert
        open={asking}
        onClose={() => setAsking(false)}
        title={d.eraseQuestion}
        description={d.eraseText}
        footer={
          <>
            <Button data-first="" onClick={() => setAsking(false)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                attempt(async () => {
                  const all = await call("erase");
                  localStorage.clear();
                  document.documentElement.dataset.motion = "";
                  resetDrafts();
                  await readPictures();
                  setAsking(false);
                  applyAppearance(all.settings);
                  set({ ...all, page: "studio" });
                  say(d.erased);
                })
              }
            >
              {d.erase}
            </Button>
          </>
        }
      />
    </>
  );
}

function About() {
  const version = useModel((m) => m.state.version);
  const a = t.settings.about;
  const link = (label: string, path: string) => (
    <Button variant="quiet" className="-ms-2.5" onClick={() => openLink(`${REPOSITORY}${path}`)}>
      {label}
      <ArrowSquareOutIcon />
    </Button>
  );
  return (
    <div className="grid justify-items-start gap-3">
      <div className="about-strip" aria-hidden>
        {(["coding", "designing", "music", "studying", "gaming"] as const).map((name) => (
          <svg key={name} viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice"><Art name={name} /></svg>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <Mark className="size-[52px] shrink-0" />
        <div>
          <p className="wide text-xl font-bold tracking-[-0.015em]">{t.app}</p>
          <p className="nums text-sm text-ink-2">{t.settings.updates.current(version)}</p>
        </div>
      </div>
      <p className="max-w-[56ch]">{a.text}</p>
      <p className="max-w-[56ch] text-sm text-ink-2">
        {a.licence} {t.settings.discord.notAffiliated}
      </p>
      <div className="grid justify-items-start">
        {link(a.source, "")}
        {link(a.report, "/issues/new/choose")}
        {link(a.privacy, "/blob/main/PRIVACY.md")}
        {link(a.thirdParty, "/blob/main/THIRD_PARTY_NOTICES.md")}
      </div>
    </div>
  );
}
