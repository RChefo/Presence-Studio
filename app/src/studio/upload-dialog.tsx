import { CaretDownIcon } from "@phosphor-icons/react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { HOSTS, type Host, usePictures } from "@/lib/pictures";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/input";
import { ServiceInfo, Services } from "./picture-services";
import { goOn, type Job, stopUpload, useUpload } from "./uploads";

/** Over every page, because a profile with a new picture can be applied from more than one. */
export function UploadDialog() {
  const job = useUpload();
  // What it showed last stays while it closes.
  const last = useRef<Job | null>(null);
  if (job) last.current = job;
  const p = t.workshop.pictures;
  return (
    <Dialog open={!!job} onClose={stopUpload} title={last.current?.repair ? p.again : p.uploadTitle} className="picture-upload max-w-[480px]">
      {last.current && <Upload job={last.current} />}
    </Dialog>
  );
}

function Upload({ job: { phase, pictures, repair } }: { job: Job }) {
  const p = t.workshop.pictures;
  const { host, agreed } = usePictures();
  const [choice, setChoice] = useState<Host | null>(null);
  const [switching, setSwitching] = useState(false);
  const service = choice ?? host;
  const consent = !agreed.includes(service);
  const waits = phase.step === "asking" || phase.step === "failed";
  const percent = phase.step === "sending" ? Math.round(phase.part * 100) : undefined;
  const showInfo = phase.step === "asking" || consent || (switching && !!choice);
  const warnStill = !HOSTS[service].moves && pictures.some((x) => x.animated);
  const infoId = useId();
  const actions = useRef<HTMLDivElement>(null);
  const wasWaiting = useRef(waits);
  // Dialog handles entry. Keep keyboard focus in the action row when its primary button changes.
  useLayoutEffect(() => {
    if (wasWaiting.current === waits) return;
    wasWaiting.current = waits;
    if (document.activeElement === document.body || actions.current?.contains(document.activeElement)) {
      actions.current?.querySelector<HTMLButtonElement>("[data-first]")?.focus();
    }
  }, [waits]);
  return (
    <div className="upload-body">
      <div className="upload-destination">
        <div className="upload-prints" aria-hidden>
          {pictures.map((x) => <img key={x.id} src={x.thumb} alt="" width={60} height={60} className="picture-checks rounded-md" />)}
        </div>
        <div className="upload-service">
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm text-ink-2">
            <bdi>{p.batch(pictures.length)}</bdi>
            {waits && (
              <button type="button" className="picture-switch" aria-expanded={switching} onClick={() => setSwitching(!switching)}>
                {p.services}<CaretDownIcon weight="bold" aria-hidden />
              </button>
            )}
          </div>
          {waits && switching
            ? <Services value={service} onChange={setChoice} />
            : <div className="upload-host"><bdi>{HOSTS[service].name}</bdi></div>}
        </div>
      </div>
      <div className="upload-message">
        {phase.step === "failed" && <div role="alert"><Problem>{p.errors[phase.problem]}</Problem></div>}
        {!waits ? (
          <div className="grid min-w-0 gap-2" role="status">
            <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
              <span>{p[phase.step]}</span>
              {percent !== undefined && <bdi className="nums" aria-hidden>{percent}%</bdi>}
            </div>
            <progress aria-label={p[phase.step]} className="picture-progress" value={percent} max={100} />
          </div>
        ) : (showInfo || warnStill) && (
          <div id={infoId} aria-live="polite" className="grid gap-2">
            {showInfo && <ServiceInfo host={service} consent />}
            {warnStill && <p className="text-sm font-semibold">{p.still}</p>}
          </div>
        )}
      </div>
      {repair && <p className="text-sm text-ink-2">{p.repairingAll}</p>}
      <div className="picture-actions" ref={actions}>
        {waits && (
          <Button data-first="" variant="primary" size="lg" aria-describedby={showInfo || warnStill ? infoId : undefined}
            onClick={() => { setSwitching(false); goOn(service); }}>
            {consent ? p.agree : phase.step === "failed" ? t.common.retry : p.use(HOSTS[service].name)}
          </Button>
        )}
        <Button data-first={waits ? undefined : ""} variant="quiet" onClick={stopUpload}>{t.common.cancel}</Button>
      </div>
    </div>
  );
}
