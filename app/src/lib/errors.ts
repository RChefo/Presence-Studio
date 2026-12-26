import { EngineError } from "@/engine/client";

/** The newest failures, for the problem report. Only the fixed name of each is kept, never its text. */
const names: string[] = [];

export function noteError(error: unknown) {
  names.push(error instanceof EngineError ? error.code : error instanceof Error ? error.constructor.name : "unknown");
  if (names.length > 5) names.shift();
}
/** The engine takes only so many profiles, rules and apps, and only so much of everything together. */
export const isFull = (error: unknown) => error instanceof EngineError && error.code === "invalid" && /^too many |too large$/.test(error.message);

export const errorNames = () => [...names];
