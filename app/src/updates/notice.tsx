import { ArrowClockwiseIcon, CheckIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { announce } from "@/lib/announce";
import { heading, keepFocus } from "@/lib/focus";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/input";
import { attempt } from "@/ui/toast";
import { Changelog } from "./changelog";
import { type Step, cancel, dismissFinished, install, isWorking, later, useOffer, useStep } from "./state";

const strip = "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1.5 border-s-4 border-act bg-panel px-5 py-2 text-sm wrap-anywhere tight:px-3";
const Strip = ({ children }: { children: ReactNode }) => <section aria-label={t.settings.sections.updates} className={strip}>{children}</section>;
const actions = "ms-auto flex max-w-full flex-wrap justify-end gap-2";

export function UpdateProgress({ step }: { step: Step }) {
  const u = t.settings.updates;
  if (step.type === "installing") {
    return (
      <p className="flex items-center gap-2 text-sm font-medium">
        <ArrowClockwiseIcon aria-hidden weight="bold" className="size-4 shrink-0" />
        {u.installing}
      </p>
    );
  }
  if (step.type !== "downloading") return null;
  const { received, total } = step;
  const ratio = total !== null && total > 0 ? Math.min(1, received / total) : undefined;
  return (
    <div className="flex w-full items-center gap-3 text-sm">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">{u.downloading}</span>
        <progress
          aria-label={u.downloading}
          max={1}
          value={ratio}
          className="h-1.5 min-w-14 flex-1 appearance-none overflow-hidden rounded-full bg-(--rule) tight:order-last tight:basis-full [&::-webkit-progress-bar]:bg-(--rule) [&::-webkit-progress-value]:bg-act"
        />
        <span className="nums flex flex-wrap gap-x-2 text-ink-2">
          {ratio !== undefined && <strong className="text-ink">{u.percent(ratio)}</strong>}
          <bdi>{u.size(received, total)}</bdi>
        </span>
      </div>
      <Button onClick={cancel}>{u.cancel}</Button>
    </div>
  );
}

export function UpdateNotice() {
  const inSettings = useModel((m) => m.page === "settings" && m.section === "updates");
  const finished = useModel((m) => m.state.finishedUpdate);
  const current = useModel((m) => m.state.version);
  const offer = useOffer();
  const step = useStep();
  const [open, setOpen] = useState(false);
  const u = t.settings.updates;

  // The strip stays mounted while Settings shows progress. Only announce phase changes.
  const message = step.type === "downloading" ? u.downloading
    : step.type === "installing" ? u.installing
    : step.type === "installFailed" && !inSettings ? u.failed
    : null;
  useEffect(() => {
    if (message) announce(message);
  }, [message]);

  if (isWorking(step) && !inSettings) return <Strip><UpdateProgress step={step} /></Strip>;
  if (finished) {
    const dismiss = async () => {
      await attempt(dismissFinished);
      keepFocus(heading);
    };
    const retry = () => {
      void attempt(dismissFinished);
      void install();
    };
    return (
      <Strip>
        <div role="status" className="min-w-0">
          {finished.ok ? (
            <p className="flex items-center gap-2 font-semibold">
              <CheckIcon aria-hidden weight="bold" className="size-4 shrink-0" />
              {u.updated(finished.version)}
            </p>
          ) : (
            <Problem>{u.restored(finished.version)}</Problem>
          )}
        </div>
        <div className={actions}>
          <Button variant="quiet" onClick={dismiss}>{t.notices.dismiss}</Button>
          {!finished.ok && offer && (
            <Button variant="primary" disabled={isWorking(step) || step.type === "checking"} onClick={retry}>
              {u.retry}
            </Button>
          )}
        </div>
      </Strip>
    );
  }
  if (inSettings || !offer) return null;

  const failed = step.type === "installFailed";
  const remind = async () => {
    setOpen(false);
    await attempt(later, t.settings.notSaved);
    keepFocus(heading);
  };
  const start = () => {
    setOpen(false);
    void install();
  };
  const buttons = (
    <>
      <Button variant="quiet" onClick={remind}>{u.later}</Button>
      <Button variant="primary" disabled={step.type === "checking"} onClick={start}>
        {failed ? u.retry : u.install}
      </Button>
    </>
  );
  return (
    <Strip>
      {failed ? (
        <Problem>{u.failed}</Problem>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <div className="nums flex flex-wrap items-center gap-x-3">
            <span className="flex items-center gap-2 font-semibold">
              <DownloadSimpleIcon aria-hidden weight="bold" className="size-5 shrink-0 text-act" />
              {u.available(offer.version)}
            </span>
            <span className="text-ink-2">{u.current(current)}</span>
          </div>
          <Button variant="quiet" className="px-2 font-semibold text-act underline underline-offset-4" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {u.whatsNew}
          </Button>
        </div>
      )}
      <div className={actions}>{buttons}</div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={u.available(offer.version)}
        description={u.current(current)}
        footer={buttons}
        className="max-w-xl"
      >
        <div role="region" aria-label={u.whatsNew} tabIndex={0}>
          <Changelog notes={offer.notes} />
        </div>
      </Dialog>
    </Strip>
  );
}
