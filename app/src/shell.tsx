import {
  CaretDownIcon, CopySimpleIcon, GearSixIcon, ListIcon, MinusIcon, SquareIcon, WarningIcon, XIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Mark } from "@/art";
import { inApp } from "@/engine/transport";
import { type Page, call, go, useModel } from "@/engine/store";
import { direction, t } from "@/i18n";
import { cn } from "@/lib/cn";
import { platform, windowAction } from "@/lib/native";
import { Output } from "@/studio/output";
import { heading, keepFocus } from "@/lib/focus";
import { Button } from "@/ui/button";
import { Menu } from "@/ui/menu";
import { attempt } from "@/ui/toast";

const pages: Page[] = ["studio", "profiles", "templates", "apps", "automations", "settings"];
const cap = "grid w-[46px] shrink-0 place-items-center text-ink-2 hover:bg-key hover:text-ink focus-visible:-outline-offset-3 [&_svg]:size-3.5";

export function TitleBar({ bare }: { bare?: boolean }) {
  const page = useModel((m) => m.page);
  const welcome = useModel((m) => m.status === "ready" && !m.settings.onboarded);
  const update = useModel((m) => !!m.state?.update);
  const item = (p: Page) => ({ label: p === "apps" ? t.workshop.linked : p === "automations" ? t.workshop.schedules : t.nav[p], current: p === page, onClick: () => go(p) });
  const badge = update && <span role="img" aria-label={t.settings.sections.updates} data-mark="" className="absolute end-1 top-1 size-2 rounded-full bg-act" />;
  const brand = <><Mark className="size-6 shrink-0" /><span>{t.app}</span></>;

  return (
    <header data-tauri-drag-region dir="ltr" className={cn("cut-bar", platform === "macos" && inApp && "pl-[calc(76px/var(--zoom))]")}>
      {bare ? <span className="cut-brand pointer-events-none">{brand}</span> : (
        <>
          <nav className="cut-home" aria-label={t.nav.main}>
            <button type="button" className="cut-brand" title={t.nav.studio}
              onClick={() => go("studio")} aria-current={page === "studio" ? "page" : undefined}>{brand}</button>
            <Menu
              trigger={<button className="cut-pages" type="button" aria-label={t.nav.pages} title={t.nav.pages}>
                <ListIcon size={19} weight="bold" />{badge}
              </button>}
              entries={pages.map(item)}
            />
          </nav>
          <Output />
          <nav dir={direction()} aria-label={t.nav.pages} className="cut-nav">
            <Menu trigger={
              <button type="button" aria-current={page === "automations" || page === "apps" ? "page" : undefined}>
                {t.cutout.automatic}<CaretDownIcon size={13} weight="bold" />
              </button>
            } entries={[item("apps"), item("automations")]} />
            <button type="button" onClick={() => go("settings")} aria-current={page === "settings" ? "page" : undefined}>
              <GearSixIcon size={17} />{t.nav.settings}{badge}
            </button>
          </nav>
        </>
      )}
      {bare && welcome && (
        <span data-tauri-drag-region dir={direction()} className="cut-intro">{t.cutout.welcome}</span>
      )}
      {platform === "windows" && inApp && <div className="cut-caps"><Caption /></div>}
    </header>
  );
}

function Caption() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    let stop: (() => void) | undefined;
    void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
      const w = getCurrentWindow();
      const read = async () => setMax(await w.isMaximized());
      await read();
      stop = await w.onResized(read);
    });
    return () => stop?.();
  }, []);
  return (
    <>
      <button type="button" tabIndex={-1} aria-label={t.window.minimise} className={cap} onClick={() => windowAction("minimize")}>
        <MinusIcon />
      </button>
      <button type="button" tabIndex={-1} aria-label={max ? t.window.restore : t.window.maximise} className={cap} onClick={() => windowAction("toggleMaximize")}>
        {max ? <CopySimpleIcon /> : <SquareIcon />}
      </button>
      <button type="button" tabIndex={-1} aria-label={t.window.close} className={cn(cap, "hover:bg-[#c42b1c] hover:text-white")} onClick={() => windowAction("close")}>
        <XIcon />
      </button>
    </>
  );
}

/** Things the engine wants the user to know, such as a file that was damaged. */
export function Notices() {
  const notices = useModel((m) => m.state.notices);
  if (!notices.length) return null;
  return (
    <div role="alert" className="flex max-h-28 items-start gap-2 overflow-y-auto bg-ink px-4 py-1.5 text-sm font-medium text-glass">
      <WarningIcon weight="fill" className="mt-1.5 size-4 shrink-0" />
      <ul className="me-auto grid gap-0.5 py-[5px]">
        {notices.map((n) => (
          <li key={n}>{t.notices[n]}</li>
        ))}
      </ul>
      <Button
        variant="quiet"
        className="text-glass hover:bg-glass/15 hover:text-glass focus-visible:outline-glass"
        onClick={async () => {
          await attempt(() => call("dismissNotices"));
          keepFocus(heading);
        }}
      >
        {t.notices.dismiss}
      </Button>
    </div>
  );
}
