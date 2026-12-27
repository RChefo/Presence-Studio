/** Our own small signs in the places where Discord has its own. Discord's artwork is not copied. */
import type { ActivityKind } from "@bindings/ActivityKind";

const PATHS = {
  controller: "M3 2h6a3 3 0 0 1 2.9 3.600l-.7 3.300a1.400 1.400 0 0 1-2.400.6L7.500 8h-3L3.200 9.500a1.400 1.400 0 0 1-2.400-.6L.100 5.600A3 3 0 0 1 3 2Zm.2 2v.8h-.8v1h.8v.8h1v-.8H5v-1h-.8V4Zm5.300 1.300a.7.7 0 1 0 0-1.400.7.7 0 0 0 0 1.400Z",
  note: "M4 2.200 10.500 1v7.200a1.900 1.900 0 1 1-1.200-1.700V3.600L5.200 4.400v5a1.900 1.900 0 1 1-1.200-1.700Z",
  tv: "M2 1.500h8A1.500 1.500 0 0 1 11.500 3v4.500A1.500 1.500 0 0 1 10 9H2A1.500 1.500 0 0 1 .5 7.500V3A1.500 1.500 0 0 1 2 1.500ZM4 10h4v1H4z",
  hourglass: "M2.500 1h7v1.200c0 1.700-1.200 2.800-2.300 3.800 1.100 1 2.300 2.100 2.300 3.800V11h-7V9.800C2.500 8.100 3.700 7 4.800 6 3.700 5 2.500 3.900 2.500 2.200Z",
  group: "M4.500 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM.8 11a3.700 3.700 0 0 1 7.400 0ZM8.500 1.100a1.700 1.700 0 1 1 0 3.400 1.700 1.700 0 0 1 0-3.400ZM8 5.500a3.300 3.300 0 0 1 3.400 3.500H9.200A4.500 4.500 0 0 0 7.300 6.500Z",
  more: "M2.400 5a1 1 0 1 1 0 2 1 1 0 0 1 0-2ZM6 5a1 1 0 1 1 0 2 1 1 0 0 1 0-2ZM9.600 5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z",
};
export type Sign = keyof typeof PATHS;
export const SIGN = { playing: "controller", competing: "controller", listening: "note", watching: "tv" } satisfies Record<ActivityKind, Sign>;

export function Sign({ name }: { name: Sign }) {
  return (
    <svg viewBox="0 0 12 12" fill="currentColor" aria-hidden>
      <path fillRule="evenodd" d={PATHS[name]} />
    </svg>
  );
}
