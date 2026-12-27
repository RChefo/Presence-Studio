import { ImageIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, PauseIcon, PlayIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Art, drawingOf } from "@/art";
import { t } from "@/i18n";
import { type Crop, MAX_ZOOM, WHOLE, area, drag, draw, fit } from "@/lib/crop";
import { uploadedAs } from "@/lib/pictures";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { Hint } from "@/ui/input";

export type Slot = "large" | "small";
export type Local = { file: File; bitmap: ImageBitmap; motion: "still" | "moves" | "stops" };

export function CropEditor({ picture, crop, onChange, locked, slot }: {
  picture: ImageBitmap;
  crop: Crop;
  onChange: (value: Crop) => void;
  locked: boolean;
  slot: Slot;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<{ id: number; x: number; y: number; side: number } | null>(null);
  const w = t.workshop;
  const percent = Math.round(crop.zoom * 100);
  const zoom = (value: number) => onChange(fit(picture, { ...crop, zoom: value }));
  useLayoutEffect(() => draw(canvas.current!, picture, crop), [picture, crop]);
  useEffect(() => {
    const target = canvas.current!;
    if (locked) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return;
      e.preventDefault();
      const by = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      onChange(fit(picture, { ...crop, zoom: crop.zoom * by }));
    };
    target.addEventListener("wheel", wheel, { passive: false });
    return () => target.removeEventListener("wheel", wheel);
  }, [picture, crop, locked, onChange]);

  return (
    <div inert={locked} className="crop-editor">
      <div className="crop-frame" data-slot-shape={slot}>
        <canvas ref={canvas} data-first="" width={512} height={512} tabIndex={0} className="crop-window picture-checks"
          aria-label={w.crop} aria-describedby="crop-help" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Plus -"
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return;
            e.currentTarget.focus({ preventScroll: true });
            e.currentTarget.setPointerCapture(e.pointerId);
            pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, side: e.currentTarget.getBoundingClientRect().width };
          }}
          onLostPointerCapture={() => { pointer.current = null; }}
          onPointerMove={(e) => {
            const prev = pointer.current;
            if (!prev || prev.id !== e.pointerId || locked) return;
            const dx = (e.clientX - prev.x) / prev.side;
            const dy = (e.clientY - prev.y) / prev.side;
            prev.x = e.clientX;
            prev.y = e.clientY;
            onChange(drag(picture, crop, dx, dy));
          }}
          onKeyDown={(e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const step = e.shiftKey ? 0.1 : 0.02;
            const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
            const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
            if (dx || dy) onChange(drag(picture, crop, dx, dy));
            else if (e.key === "+" || e.key === "=") zoom(crop.zoom + 0.1);
            else if (e.key === "-") zoom(crop.zoom - 0.1);
            else return;
            e.preventDefault();
          }}
        />
      </div>
      <div className="crop-controls">
        <div>
          <IconButton label={w.zoom + " −"} disabled={crop.zoom <= 1} onClick={() => zoom(crop.zoom - .1)}>
            <MagnifyingGlassMinusIcon />
          </IconButton>
          <input className="min-w-0 flex-1 accent-act" aria-label={w.zoom} aria-valuetext={percent + "%"}
            type="range" min={1} max={MAX_ZOOM} step={.01} value={crop.zoom} onChange={(e) => zoom(e.target.valueAsNumber)} />
          <IconButton label={w.zoom + " +"} disabled={crop.zoom >= MAX_ZOOM} onClick={() => zoom(crop.zoom + .1)}>
            <MagnifyingGlassPlusIcon />
          </IconButton>
        </div>
        <div className="justify-between">
          <span className="nums ps-2 text-sm text-ink-2" aria-hidden>{percent}%</span>
          <Button variant="quiet" idle={crop === WHOLE} onClick={() => onChange(WHOLE)}>{w.pictures.reset}</Button>
        </div>
      </div>
      <Hint id="crop-help">{w.crop}</Hint>
      <span role="status" className="sr-only">
        {w.pictures.moved(Math.round(crop.x * 100), Math.round(crop.y * 100), percent)}
      </span>
    </div>
  );
}

/** Only the small live proof plays, and only on request. Keep the crop still for positioning. */
function Gif({ file, picture, crop }: { file: File; picture: ImageBitmap; crop: Crop }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  const { left, top, side } = area(picture, crop);
  return url ? <img src={url} alt="" className="absolute max-w-none" draggable={false}
    style={{ width: picture.width / side * 100 + "%", left: -left / side * 100 + "%", top: -top / side * 100 + "%" }} /> : null;
}

function Cropped({ source, crop, play }: { source: Local; crop: Crop; play: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) draw(canvas.current, source.bitmap, crop);
  }, [source, crop, play]);
  return play ? <Gif file={source.file} picture={source.bitmap} crop={crop} /> :
    <canvas width={120} height={120} className="size-full" ref={canvas} />;
}

/** Read the already displayed companion once. Never export this canvas or request the link again. */
function ExistingImage({ slot }: { slot: Slot }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const image = document.querySelector<HTMLImageElement>(`.cut-pair [data-slot="${slot}"] img`);
    if (!image) return;
    const paint = () => {
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const context = canvas.current?.getContext("2d");
      if (!side || !context) return;
      context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 120, 120);
      setShown(true);
    };
    if (image.complete) paint();
    else image.addEventListener("load", paint);
    return () => image.removeEventListener("load", paint);
  }, [slot]);
  return (
    <>
      <canvas width={120} height={120} ref={canvas} className="size-full" hidden={!shown} />
      {!shown && <ImageIcon size="55%" />}
    </>
  );
}

function Companion({ src, slot }: { src: string; slot: Slot }) {
  const art = drawingOf(src);
  const local = uploadedAs(src);
  if (art) return <Art name={art} />;
  if (local) return <img src={local.thumb} alt="" className="size-full" />;
  return src ? <ExistingImage key={src} slot={slot} /> : <ImageIcon size="55%" />;
}

export function SlotPreview({ slot, companion, source, crop, animated }: {
  slot: Slot;
  companion: string;
  source: Local;
  crop: Crop;
  animated: boolean;
}) {
  const p = t.workshop.pictures;
  const [playing, setPlaying] = useState(false);
  const small = slot === "small";
  const image = <Cropped source={source} crop={crop} play={animated && playing} />;
  return (
    <div className="picture-proof">
      <div className="picture-proof-pair" aria-hidden dir="ltr">
        <div>{small ? <Companion src={companion} slot="large" /> : image}</div>
        {(small || companion) && <div>{small ? image : <Companion src={companion} slot="small" />}</div>}
      </div>
      <div className="grid min-w-0 gap-0.5">
        <strong>{p.preview}</strong>
        <Hint>{t.editor[`${slot}Image`]} · <bdi>{p.size[slot]}</bdi></Hint>
      </div>
      {animated && (
        <IconButton className="ms-auto" label={playing ? p.stop : p.play} onClick={() => setPlaying(!playing)}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </IconButton>
      )}
    </div>
  );
}
