import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** Our own sizes. Without them `text-body` counts as a colour and takes the place of the real one. */
const merge = extendTailwindMerge({ extend: { theme: { text: ["md", "body"] } } });

export const cn = (...values: ClassValue[]) => merge(clsx(values));
