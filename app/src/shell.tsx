import { CaretDownIcon, CircleHalfIcon, CopySimpleIcon, MinusIcon, SquareIcon, WarningIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Mark } from "@/art";
import { inApp } from "@/engine/transport";
import { type Page, call, changeSettings, get, go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { platform, windowAction } from "@/lib/native";
import { ConnectionStatus } from "@/studio/connection";
import { heading, keepFocus } from "@/lib/focus";
import { Button } from "@/ui/button";
import { Menu } from "@/ui/menu";
import { Tooltip } from "@/ui/tooltip";
import { attempt } from "@/ui/toast";

const TABS: Page[] = ["studio", "profiles", "templates", "automations", "apps", "settings"];
const cap = "grid w-11 shrink-0 place-items-center text-ink-2 hover:bg-key hover:text-ink focus-visible:-outline-offset-3 [&_svg]:size-3.5";

export function TitleBar({ bare }: { bare?: boolean }) {
  const page = useModel((m) => m.page);
  const update = useModel((m) => !!m.state?.update);
  const dark = useModel((m) => (m.settings ? document.documentElement.dataset.theme === "dark" : true));
  return (
    // The window is moved by the empty parts of the bar.
    <header data-tauri-drag-region className={cn("flex h-10 items-stretch bg-panel", platform === "macos" && inApp && "ps-[calc(76px/var(--zoom))]")}>
      <span role="img" aria-label={t.app} className="pointer-events-none grid w-12 shrink-0 place-items-center tight:w-10">
        <Mark className="size-[18px]" />
      </span>
      {!bare && (
        <>
          <nav aria-label={t.nav.main} className="flex tight:hidden">
            {TABS.map((p) => (
              <button
                key={p}
                type="button"
                aria-current={page === p ? "page" : undefined}
                onClick={() => go(p)}
                className="relative px-3 font-medium text-ink-3 transition-colors hover:text-ink focus-visible:-outline-offset-3 aria-[current]:bg-room aria-[current]:font-semibold aria-[current]:text-ink"
              >
                {t.nav[p]}
                {p === "settings" && update && <span role="img" aria-label={t.settings.sections.updates} data-mark="" className="absolute end-1 top-2 size-1.5 bg-ink" />}
              </button>
            ))}
          </nav>
          {/* With little room the pages are in a menu, so that the window can still be moved and closed. */}
          <nav aria-label={t.nav.main} className="hidden min-w-0 tight:flex">
            <Menu
              trigger={
                <button type="button" aria-label={`${t.nav.pages}: ${t.nav[page]}`} className="flex min-w-0 items-center gap-1.5 bg-room px-3 font-semibold hover:bg-key focus-visible:-outline-offset-3 data-popup-open:bg-key">
                  <span className="truncate">{t.nav[page]}</span>
                  <CaretDownIcon weight="bold" className="size-3 shrink-0" />
                </button>
              }
              entries={TABS.map((p) => ({ label: t.nav[p], current: p === page, onClick: () => go(p) }))}
            />
          </nav>
          <div className="pointer-events-none min-w-0 flex-1" />
          <ConnectionStatus />
          <Tooltip text={t.settings.general.theme} side="bottom">
            <button
              type="button"
              aria-label={`${t.settings.general.theme}: ${dark ? t.settings.general.themes.light : t.settings.general.themes.dark}`}
              className={cap}
              onClick={() => attempt(() => changeSettings({ appearance: { ...appearance(), theme: dark ? "light" : "dark" } }))}
            >
              <CircleHalfIcon />
            </button>
          </Tooltip>
        </>
      )}
      {bare && <div className="pointer-events-none flex-1" />}
      {platform === "windows" && inApp && <Caption />}
    </header>
  );
}
const appearance = () => get().settings.appearance;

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
