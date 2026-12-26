/** Rules for reports that hold for editors and browsers alike. See `docs/PROTOCOL.md`. */

/** The engine cuts longer values as well. */
const MAX_VALUE = 256;
const INTERVAL_MS = 1000;
/** One switch arrives as several events. Waiting for the last one avoids half a report. */
const SETTLE_MS = 80;

/** Keep only what the user allowed, and nothing that is empty. */
export function permitted<Name extends string>(
  values: Partial<Record<Name, string>>,
  allowed: { has(name: string): boolean },
): Partial<Record<Name, string>> {
  const out: Partial<Record<Name, string>> = {};
  for (const name of Object.keys(values) as Name[]) {
    const value = values[name]?.trim();
    if (value && allowed.has(name)) out[name] = Array.from(value).slice(0, MAX_VALUE).join("");
  }
  return out;
}

/** Sends at most one report a second, and only when it differs from the last one. */
export class Pacer<Report> {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sentAt = -Infinity;
  private sent: Report | undefined;
  private readonly make: () => Report | undefined;
  private readonly send: (report: Report) => void;
  private readonly same: (a: Report, b: Report) => boolean;

  constructor(
    make: () => Report | undefined,
    send: (report: Report) => void,
    same: (a: Report, b: Report) => boolean = (a, b) => JSON.stringify(a) === JSON.stringify(b),
  ) {
    this.make = make;
    this.send = send;
    this.same = same;
  }

  /** Something may have changed. Cheap, because it runs for every key press. */
  poke(): void {
    this.timer ??= setTimeout(() => this.flush(), Math.max(SETTLE_MS, this.sentAt + INTERVAL_MS - Date.now()));
  }

  /** The other side knows nothing any more. */
  forget(): void {
    this.sent = undefined;
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.sent = undefined;
  }

  private flush(): void {
    this.timer = undefined;
    const report = this.make();
    if (!report || (this.sent && this.same(this.sent, report))) return;
    this.sent = report;
    this.sentAt = Date.now();
    this.send(report);
  }
}
