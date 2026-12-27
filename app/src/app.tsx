import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Component, type ReactNode, type RefObject, Suspense, lazy, useEffect, useLayoutEffect, useRef } from "react";
import { type Page, changeTextSize, get, start, useModel } from "@/engine/store";
import { direction, t } from "@/i18n";
import { useAnnouncement } from "@/lib/announce";
import { heading, keepFocus } from "@/lib/focus";
import { slide } from "@/lib/motion";
import { ProfileDetails } from "@/profiles/details";
import { Studio } from "@/studio";
import { UploadDialog } from "@/studio/upload-dialog";
import { tidyUnused } from "@/studio/uploads";
import { Button } from "@/ui/button";
import { Toaster, attempt, clearErrors } from "@/ui/toast";
import { TooltipProvider } from "@/ui/tooltip";
import { isWorking, useOffer, useStep } from "@/updates/state";
import { Notices, TitleBar } from "./shell";

// Only the first page is loaded with the window.
const Profiles = lazy(() => import("@/profiles").then((m) => ({ default: m.Profiles })));
const Templates = lazy(() => import("@/templates").then((m) => ({ default: m.Templates })));
const Automations = lazy(() => import("@/automations").then((m) => ({ default: m.Automations })));
const Apps = lazy(() => import("@/apps").then((m) => ({ default: m.Apps })));
const Settings = lazy(() => import("@/settings").then((m) => ({ default: m.Settings })));
const UpdateNotice = lazy(() => import("@/updates/notice").then((m) => ({ default: m.UpdateNotice })));
const Onboarding = lazy(() => import("@/onboarding").then((m) => ({ default: m.Onboarding })));

const PAGES: Record<Page, () => ReactNode> = {
  studio: () => <Studio />,
  profiles: () => <Profiles />,
  templates: () => <Templates />,
  automations: () => <Automations />,
  apps: () => <Apps />,
  settings: () => <Settings />,
};

export function App() {
  const status = useModel((m) => m.status);
  const page = useModel((m) => m.page);
  const onboarded = useModel((m) => m.settings?.onboarded);
  const lastPage = useRef(page);
  const ready = status === "ready";
  const place = `${page} ${onboarded}`;
  const lastPlace = useRef(place);
  useTextSizeKeys();
  useEffect(() => { if (ready) tidyUnused(); }, [ready]);
  return (
    <DirectionProvider direction={direction()}>
      <TooltipProvider delay={500}>
        <div className="zoomed grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)]">
          <TitleBar bare={!ready || !onboarded} />
          <div>
            {ready && <Notices />}
            {ready && onboarded && <Updating />}
          </div>
          <main className="min-h-0 overflow-hidden">
            <Guard key={page}>
              <Suspense>
                {!ready ? <NotReady status={status} /> : onboarded ? (
                  <PageBody page={page} last={lastPage} />
                ) : <Onboarding />}
                <Arrival place={place} last={lastPlace} />
              </Suspense>
            </Guard>
          </main>
        </div>
        {ready && <ProfileDetails />}
        {ready && <UploadDialog />}
        <Toaster />
        <Announcer />
      </TooltipProvider>
    </DirectionProvider>
  );
}

// Mount inside Suspense so lazy pages enter when their content is ready. The bar stays put.
function PageBody({ page, last }: { page: Page; last: RefObject<Page> }) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const order = Object.keys(PAGES);
    const from = last.current;
    last.current = page;
    if (from === "templates" && page === "studio" && body.current?.querySelector(".cut-scene")?.getAnimations?.().length) return;
    slide(body.current, order.indexOf(page) - order.indexOf(from));
  }, [page, last]);
  return <div ref={body} className="h-full">{PAGES[page]()}</div>;
}

function Updating() {
  const finished = useModel((m) => m.state.finishedUpdate);
  const offer = useOffer();
  const step = useStep();
  if (!finished && !offer && !isWorking(step)) return null;
  return (
    <Suspense>
      <UpdateNotice />
    </Suspense>
  );
}

/**
 * The control that changed the page is often gone with the old one. Then go on in the new page.
 * This is beside the page inside Suspense, so it runs when a page that had to load is there.
 */
function Arrival({ place, last }: { place: string; last: RefObject<string> }) {
  useEffect(() => {
    if (last.current === place) return;
    last.current = place;
    clearErrors();
    // Let a new template introduce itself before exposing the editable live values.
    keepFocus(...(get().page === "studio" ? ["main h1[data-template-entry]", "#edit-name"] : []), heading);
  }, [place, last]);
  return null;
}

function useTextSizeKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || get().status !== "ready") return;
      const by = e.key === "+" || e.key === "=" ? 1 : e.key === "-" || e.key === "_" ? -1 : e.key === "0" ? 0 : null;
      if (by === null) return;
      e.preventDefault();
      void attempt(() => changeTextSize(by), t.settings.notSaved);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}

const Announcer = () => (
  <p role="status" className="sr-only">
    {useAnnouncement()}
  </p>
);

function NotReady({ status }: { status: string }) {
  if (status === "connecting") return <p className="sr-only">{t.lost.connecting}</p>;
  const lost = status === "lost";
  return (
    <div role="alert" className="grid h-full place-content-center justify-items-start gap-2 overflow-y-auto p-8 low:p-4">
      <h1 className="wide text-lg font-bold">{lost ? t.lost.title : t.lost.failedTitle}</h1>
      <p className="max-w-[48ch] text-ink-2">{lost ? t.lost.text : t.lost.failedText}</p>
      <Button variant="primary" size="lg" className="mt-2" onClick={() => void start()}>
        {t.lost.restart}
      </Button>
    </div>
  );
}

/** A mistake in one page must not leave an empty window, or follow the user to the next page. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div role="alert" className="grid h-full place-content-center justify-items-start gap-2 overflow-y-auto p-8 low:p-4">
        <h1 className="wide text-lg font-bold">{t.crash.title}</h1>
        <p className="text-ink-2">{t.crash.text}</p>
        <Button variant="primary" size="lg" className="mt-2" onClick={() => location.reload()}>
          {t.crash.reload}
        </Button>
      </div>
    );
  }
}
