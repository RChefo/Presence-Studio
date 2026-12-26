import { useState } from "react";

/** An image from the web that can fail. The browser would only draw a small broken sign for that. */
export function useWebImage(src: string | null) {
  const [result, setResult] = useState<{ src: string; ok: boolean } | null>(null);
  const known = src !== null && result?.src === src ? result.ok : null;
  return {
    /** Loaded, and nothing is wrong with it. */
    good: known === true,
    broken: known === false,
    /** For an `img` with the address as its key. */
    props: {
      src: src ?? undefined,
      alt: "",
      referrerPolicy: "no-referrer",
      draggable: false,
      onLoad: () => src && setResult({ src, ok: true }),
      onError: () => src && setResult({ src, ok: false }),
    } as const,
  };
}
