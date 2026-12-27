import { memo, type ReactNode, useState } from "react";
import { drawingOf } from "@/art";
import { useLocalPicture } from "@/lib/pictures";
import type { Drawing } from "./drawings";

// A wide composition per drawing, with the important shapes outside the centre 300px.
const panels: Record<Drawing, ReactNode> = {
  coding: (
    <>
      <path fill="#0e3b3e" d="M0 0h1200v440H0Z" />
      <path fill="#ff7952" d="M984 55h56v80h-56z" />
      <path fill="#226f69" d="M-80 440 181 50 460 440M668 440 898 96 1142 440z" />
      <path fill="#f7e8c3" d="M-80 440 91 204 271 440M805 440 897 294 986 440z" />
      <path fill="#72d3b6" d="m862 440 202-276 200 276zM156 440 350 182 544 440z" />
      <path fill="#0e3b3e" d="M948 440 1064 280 1178 440h-64l-50-66-44 66zM236 440 350 285 460 440h-64l-46-65-44 65z" />
    </>
  ),
  gaming: (
    <>
      <rect width="1200" height="440" fill="#f29a3c" />
      <circle cx="996" cy="177" r="131" fill="#ffe6a6" />
      <path fill="#c2492f" d="M0 203h100v-52h70v52h100v57h90v66h518v-62h143v-62h179v238H0z" />
      <path fill="#6e1d3b" d="M0 351h180v-72h78v71h95v61h476v-59h183v-46h121v-48h67v182H0zM869 154h30v30h-30zM918 113h30v30h-30z" />
      <path fill="#fff" d="M203 201h26v26h-26zM192 227h48v26h-48zM192 253h16v26h-16zM224 253h16v26h-16z" />
    </>
  ),
  studying: (
    <>
      <rect width="1200" height="440" fill="#23503f" />
      <path d="M0 440 155 110H295L550 440M700 440 890 110H1030L1200 440Z" fill="#f6d779" />
      <path d="M155 110a70 70 0 0 1 140 0ZM890 110a70 70 0 0 1 140 0ZM216 0h18v50h-18zM951 0h18v50h-18z" fill="#17382c" />
      <g transform="translate(670 18) scale(4.1)">
        <path fill="#fff" d="M69 78C58 70 42 70 28 74v30c14-4 30-4 41 4z" />
        <path fill="#F1E4C4" d="M69 78c11-8 27-8 41-4v30c-14-4-30-4-41 4z" />
        <path fill="#D9472F" d="M88 71.500h10V96l-5-5-5 5z" />
      </g>
    </>
  ),
  working: (
    <>
      <rect width="1200" height="440" fill="#e9dfc8" />
      <g transform="translate(30 -134) scale(5.6)">
        <path fill="#D9552B" d="M22 30h52v54H22z" />
        <path fill="#fff" d="M30 40h36v5H30zM30 51h36v5H30zM30 62h22v5H30z" />
      </g>
      <g transform="translate(465 -90) scale(5.4)">
        <path fill="#16294A" d="M84 56h20v28H84z" />
        <path d="M104 62h6a6 6 0 0 1 0 14h-6" fill="none" stroke="#16294A" strokeWidth="4" />
        <path fill="#F4B63F" d="M88 34h4v14h-4zM96 28h4v20h-4z" />
      </g>
      <path d="M0 364h1200v76H0z" fill="#2b4c7e" />
    </>
  ),
  designing: (
    <>
      <rect width="1200" height="440" fill="#f6afbd" />
      <circle cx="213" cy="325" r="262" fill="#ee502f" />
      <path fill="#2c2553" d="M727 440C794 154 1020 92 1200 132V440Z" />
      <path fill="#ffdd86" d="M727 440Q770 276 919 186Q938 379 727 440" />
      <path d="M-36 364C132 -16 306 491 573 302S900 306 1090 115" fill="none" stroke="#fff8ec" strokeWidth="19" />
      <path d="M1090 115L926 76" stroke="#292349" strokeWidth="9" />
      <circle cx="926" cy="76" r="19" fill="#292349" />
      <path fill="#fff9ee" d="M1056 81h68v68h-68zM64 172h68v68H64z" />
    </>
  ),
  streaming: (
    <>
      <rect width="1200" height="440" fill="#a9d7da" />
      <path fill="#f05c3b" d="M0 0h410L0 410Z" />
      <g transform="translate(630 -142) scale(5.8)">
        <circle cx="66" cy="66" r="44" fill="#16324C" />
        <circle cx="66" cy="66" r="33" fill="#2C7F95" />
        <circle cx="66" cy="66" r="20" fill="#0D2032" />
        <path fill="#F7F1DF" d="M66 33a33 33 0 0 1 28.600 16.500L83.300 56A20 20 0 0 0 66 46z" />
        <circle cx="59" cy="73" r="5" fill="#A9D7DA" />
      </g>
    </>
  ),
  music: (
    <>
      <rect width="1200" height="440" fill="#d8402f" />
      <g transform="translate(-82 -137) scale(6)">
        <circle cx="50" cy="66" r="50" fill="#1C1A20" />
        <g fill="none" stroke="#4A4450" strokeWidth="2">
          <circle cx="50" cy="66" r="42" />
          <circle cx="50" cy="66" r="34" />
          <circle cx="50" cy="66" r="26" />
        </g>
        <circle cx="50" cy="66" r="17" fill="#F5C441" />
        <circle cx="50" cy="66" r="3.500" fill="#1C1A20" />
      </g>
      <g transform="translate(528 -64) scale(5)">
        <path d="M106 8v44L76 80" fill="none" stroke="#FBEFD9" strokeWidth="5" />
        <path fill="#FBEFD9" d="M97 4h18v14H97zM70 76l9-8 6 7-9 8z" />
      </g>
    </>
  ),
  watching: (
    <>
      <rect width="1200" height="440" fill="#1e2447" />
      <path fill="#f4d35e" d="M210 66 530 345H-110ZM990 66 1310 345H670Z" />
      <path fill="#fbebb0" d="M210 66 364 345H56ZM990 66 1144 345H836Z" />
      <path fill="#e4572e" d="M0 345h1200v95H0z" />
      <circle cx="210" cy="57" r="37" fill="#fff" />
      <circle cx="990" cy="57" r="37" fill="#fff" />
      <path d="M36 293a47 47 0 0 1 94 0v68h-94z" fill="#1e2447" />
      <path d="M204 293a47 47 0 0 1 94 0v68h-94z" fill="#1e2447" />
      <path d="M372 293a47 47 0 0 1 94 0v68h-94z" fill="#1e2447" />
      <path d="M740 293a47 47 0 0 1 94 0v68h-94z" fill="#1e2447" />
      <path d="M908 293a47 47 0 0 1 94 0v68h-94z" fill="#1e2447" />
      <path d="M1076 293a47 47 0 0 1 94 0v68h-94z" fill="#1e2447" />
    </>
  ),
  reading: (
    <>
      <rect width="1200" height="440" fill="#c94f6d" />
      <path fill="#7a1f3d" d="M0 333h1200v108H0z" />
      <circle cx="1030" cy="90" r="55" fill="#f6c453" />
      <g transform="translate(-70 -19) scale(4.5)">
        <path fill="#F7EBD0" d="M60 46C48 34 28 32 12 36v56c16-4 36-2 48 8z" />
        <path fill="#EAD3A6" d="M60 46c12-12 32-14 48-10v56c-16-4-36-2-48 8z" />
        <path fill="none" stroke="#C94F6D" strokeWidth="4" d="M22 52c9-1 19 1 27 5M22 66c9-1 19 1 27 5M98 52c-9-1-19 1-27 5M98 66c-9-1-19 1-27 5" />
      </g>
      <path d="M755 440V267Q970 146 1220 219v221z" fill="#ead3a6" />
      <path fill="none" stroke="#c94f6d" strokeWidth="12" d="M881 297q125-49 230-22M881 370q125-49 230-22" />
    </>
  ),
  custom: (
    <>
      <rect width="1200" height="440" fill="#efeae0" />
      <path fill="#2e5e4e" d="M0 180h330v260H0z" />
      <circle cx="272" cy="184" r="178" fill="#f08a4b" />
      <path fill="#1f3340" d="M802 76l398 364H802z" />
      <path fill="#f3c74f" d="M981 55h138v138H981z" />
    </>
  ),
};

export const Scene = memo(function Scene({ src }: { src: string }) {
  const drawing = drawingOf(src);
  const local = useLocalPicture(src);
  if (drawing && Object.hasOwn(panels, drawing)) {
    return (
      <svg className="cut-scene" viewBox="0 0 1200 440" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {panels[drawing]}
      </svg>
    );
  }
  return <Collage key={src} url={local ?? (src.startsWith("https://") ? src : undefined)} />;
});

// The same two cuts work empty, during loading and after a failed request.
// Read intrinsic dimensions only. Keep small images at their native size inside a paper mount.
function Collage({ url }: { url?: string }) {
  const [pixels, setPixels] = useState(0);
  const size = `min(100%, calc(${pixels}px / var(--zoom)))`;
  const print = url && pixels > 0 && (
    <img alt="" src={url} referrerPolicy="no-referrer" draggable={false}
      style={{ width: size, height: size }} />
  );

  return (
    <div aria-hidden className="cut-scene cut-collage">
      {url && (
        <img hidden alt="" src={url} referrerPolicy="no-referrer" draggable={false}
          onLoad={({ currentTarget: img }) => setPixels(Math.floor(Math.min(img.naturalWidth, img.naturalHeight) / Math.max(1, devicePixelRatio)))}
          onError={() => setPixels(0)} />
      )}
      <span className="cut-circle">{print}</span>
      <span className="cut-square">{print}</span>
    </div>
  );
}
