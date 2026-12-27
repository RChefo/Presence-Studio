import { ArrowLeftIcon, FolderOpenIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Art } from "@/art";
import { t } from "@/i18n";
import { WHOLE } from "@/lib/crop";
import { focusSoon } from "@/lib/focus";
import { UploadError, keepPicture, movement, prepare } from "@/lib/pictures";
import { Button, button } from "@/ui/button";
import { Hint, Problem } from "@/ui/input";
import { CropEditor, type Local, type Slot, SlotPreview } from "./picture-crop";

export type PictureDrop = File | string;
/** Prefer a real file over the origin link that some browsers include with it. */
export function droppedPicture(data: DataTransfer): PictureDrop | null {
  const file = data.files[0];
  if (file) return file;
  const link = (data.getData("text/uri-list") || data.getData("text/plain"))
    .split(/\r?\n/).map((s) => s.trim()).find((s) => /^https:\/\/\S+$/i.test(s));
  return link?.replace(/^https:/i, "https:") ?? null;
}

export const portal = (id: string) => `https://discord.com/developers/applications/${id}/rich-presence/assets`;

export function UploadButton({ choose }: { choose: () => void }) {
  const p = t.workshop.pictures;
  return (
    <button type="button" data-first="" className="picture-drop" onClick={choose}
      aria-label={p.upload} aria-describedby="picture-paste" aria-keyshortcuts="Control+v Meta+v">
      <span className="picture-prints" aria-hidden>
        <Art name="music" /><Art name="coding" />
      </span>
      <span className="grid justify-items-center gap-2">
        <span className={button({ variant: "primary", size: "lg" })}>
          <FolderOpenIcon weight="bold" aria-hidden />{p.upload}
        </span>
        <span id="picture-paste">{p.paste} <kbd>{p.shortcut}</kbd></span>
      </span>
    </button>
  );
}

interface Props {
  slot: Slot;
  companion: string;
  onBack: () => void;
  onReplace: () => void;
  onPick: (src: string) => void;
}

/** The caller remounts on each choice, including a second pick of the same file. */
export function Computer({ file, ...props }: Props & { file: File }) {
  const [local, setLocal] = useState<Local | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let closed = false;
    let resource: ImageBitmap | undefined;
    const read = async () => {
      try {
        const bitmap = await createImageBitmap(file);
        if (closed) return bitmap.close();
        resource = bitmap;
        if (!bitmap.width || !bitmap.height) throw new Error();
        const motion = await movement(file);
        if (!closed) setLocal({ bitmap, file, motion });
      } catch {
        if (!closed) setFailed(true);
      }
    };
    void read();
    return () => { closed = true; resource?.close(); };
  }, [file]);

  if (local) return <Editor source={local} {...props} />;
  return (
    <div className="grid gap-3">
      <Button variant="quiet" className="justify-self-start" onClick={props.onBack}>
        <ArrowLeftIcon className="rtl:-scale-x-100" />{t.common.back}
      </Button>
      {failed ? (
        <>
          <div role="alert"><Problem>{t.workshop.fileError}</Problem></div>
          <UploadButton choose={props.onReplace} />
        </>
      ) : <p className="py-10 text-center text-ink-2" role="status">{t.workshop.openingFile}</p>}
    </div>
  );
}

/** Cuts the picture and puts it into the draft. It stays on this computer until the profile is applied. */
function Editor({ source, slot, companion, onBack, onReplace, onPick }: Props & { source: Local }) {
  const p = t.workshop.pictures;
  const [crop, setCrop] = useState(WHOLE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const moves = source.motion === "moves";
  const view = useRef<HTMLDivElement>(null);
  const here = useRef(true);
  useLayoutEffect(() => {
    here.current = true;
    focusSoon(() => view.current?.querySelector("[data-first]"));
    return () => void (here.current = false);
  }, []);

  const use = async () => {
    setBusy(true);
    setError("");
    try {
      const kept = await keepPicture(await prepare(source.file, source.bitmap, crop, moves));
      if (here.current) onPick(kept.url);
    } catch (reason) {
      if (here.current) setError(p.errors[reason instanceof UploadError && reason.problem === "tooLarge" ? "tooLarge" : "unreadable"]);
    } finally {
      if (here.current) setBusy(false);
    }
  };

  return (
    <div ref={view} className="grid min-w-0 gap-3">
      <div className="picture-file">
        <Button variant="quiet" disabled={busy} onClick={onBack}>
          <ArrowLeftIcon className="rtl:-scale-x-100" />{t.common.back}
        </Button>
        <bdi className="truncate font-semibold" title={source.file.name}>{source.file.name}</bdi>
        <Button variant="quiet" disabled={busy} onClick={onReplace}>{t.editor.replace}</Button>
      </div>
      <div className="crop-layout">
        <CropEditor picture={source.bitmap} crop={crop} slot={slot} locked={busy} onChange={(next) => {
          setCrop(next);
          setError("");
        }} />
        <div className="picture-decision">
          <SlotPreview source={source} slot={slot} companion={companion} crop={crop} animated={moves && !busy} />
          <div className="grid gap-1">
            {slot === "small" && <Hint>{p.square}</Hint>}
            {source.motion === "stops" && <Hint>{p.firstFrame}</Hint>}
            <div id="picture-local"><Hint>{p.local}</Hint></div>
          </div>
          {error && <div role="alert"><Problem>{error}</Problem></div>}
          <div className="picture-actions">
            <Button variant="primary" size="lg" className="w-full" busy={busy} aria-describedby="picture-local" onClick={() => void use()}>{p.usePicture}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
