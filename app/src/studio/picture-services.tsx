import { ArrowSquareOutIcon, TrashIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { useModel } from "@/engine/store";
import { t } from "@/i18n";
import { announce } from "@/lib/announce";
import { keepFocus } from "@/lib/focus";
import { openLink } from "@/lib/native";
import { HOSTS, type Host, type Picture, isLocal, removePicture, usePictures } from "@/lib/pictures";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Hint, Problem } from "@/ui/input";
import { Segmented } from "@/ui/segmented";

/** Changing the selection is local. Only an explicit agreement can call chooseHost. */
export function Services({ value, onChange }: { value: Host; onChange: (host: Host) => void }) {
  return (
    <Segmented<Host> label={t.workshop.pictures.service} value={value} onChange={onChange}
      className="picture-services"
      options={Object.entries(HOSTS).map(([key, item]) => ({ value: key as Host, label: item.name }))}
    />
  );
}

export function ServiceInfo({ host, consent }: { host: Host; consent: boolean }) {
  const p = t.workshop.pictures;
  const { name, terms } = HOSTS[host];
  return (
    <div className="grid gap-2 text-ink-2">
      {consent && <p className="text-ink">{p.public(name)}</p>}
      <p className="font-semibold text-ink">{p.deletion[host]}</p>
      <p className="text-sm">
        {p.info[host]}{" "}
        <a href={terms} onClick={(e) => { e.preventDefault(); void openLink(terms); }}
          className="inline-block font-semibold underline underline-offset-2 hover:text-act">
          {p.rules(name)} <ArrowSquareOutIcon className="inline size-3.5 align-text-bottom" aria-hidden />
        </a>
      </p>
    </div>
  );
}

/** The list is shared by Privacy and the picture window. No public links are fetched here. */
export function UploadList({ open, onClose, current }: {
  open: boolean;
  onClose: () => void;
  current?: { id: string; large: string; small: string };
}) {
  const items = usePictures().items.filter((item) => !isLocal(item.url));
  const library = useModel((m) => m.library);
  const [selected, setSelected] = useState<Picture | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const nextRow = useRef(0);
  const p = t.workshop.pictures;
  const service = selected && HOSTS[selected.host];
  const remote = !!(service?.deletes && selected?.canDelete);
  // Include both saved profiles and pending edits, counting each profile once.
  const uses = selected ? library.profiles.filter(({ id, activity }) => {
    if (current?.id === id && (current.large === selected.url || current.small === selected.url)) return true;
    return [activity, library.drafts[id]].some((a) => a && (a.large.src === selected.url || a.small.src === selected.url));
  }).length : 0;

  const remove = async () => {
    if (!selected || busy) return;
    nextRow.current = items.findIndex((item) => item.id === selected.id);
    setBusy(true);
    setFailed(false);
    try {
      await removePicture(selected.id);
      setSelected(null);
      announce(remote ? p.deleted : p.removed);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title={p.uploads} className="picture-uploads">
      {!items.length && <p role="status" className="text-ink-2">{p.empty}</p>}
      <ul>
        {items.map((picture, i) => {
          const host = HOSTS[picture.host];
          return (
            <li key={picture.id} className="flex flex-wrap items-center gap-3 border-b border-rule py-2">
              <img width={54} height={54} src={picture.thumb} loading="lazy" alt="" className="picture-checks rounded-md" />
              <div className="me-auto min-w-0">
                <bdi className="font-semibold">{host.name}</bdi>
                <Hint>{new Date(picture.addedMs).toLocaleDateString()}</Hint>
              </div>
              <Button data-remove="" variant="quiet" aria-label={t.common.remove + " · " + p.item(i + 1, host.name)}
                onClick={() => { setSelected(picture); setFailed(false); }}>
                <TrashIcon />{t.common.remove}
              </Button>
            </li>
          );
        })}
      </ul>
      <Button data-done="" className="mt-4" onClick={onClose}>{t.common.done}</Button>
      <Dialog open={!!selected} alert onClose={() => { if (!busy) setSelected(null); }}
        onClosed={() => keepFocus(() => {
          const rows = document.querySelectorAll<HTMLElement>(".picture-uploads [data-remove]");
          return rows[Math.min(nextRow.current, rows.length - 1)] ?? document.querySelector(".picture-uploads [data-done]");
        })}
        title={remote && service ? p.deleteAsk(service.name) : p.removeHere}
        className="picture-confirm"
        footer={
          <>
            <Button data-first="" idle={busy} onClick={() => setSelected(null)}>{t.common.cancel}</Button>
            <Button variant="danger" busy={busy} onClick={() => void remove()}>
              {remote && service ? p.delete(service.name) : p.remove}
            </Button>
          </>
        }>
        {selected && service && (
          <div className="grid gap-3">
            <img width={76} height={76} alt="" src={selected.thumb} className="picture-checks rounded-md" />
            <p>{remote ? p.deleteHelp : service.deletes ? p.cannotDelete : p.removeHelp(service.name)}</p>
            {uses > 0 && <Problem>{p.used(uses)} {remote ? p.usedDeleted : p.usedRemoved}</Problem>}
            {failed && <div role="alert"><Problem>{p.removeFailed}</Problem></div>}
          </div>
        )}
      </Dialog>
    </Dialog>
  );
}
