import type { AppRef } from "@bindings/AppRef";
import type { Everything } from "@bindings/Everything";
import type { Library } from "@bindings/Library";
import type { Preview } from "@bindings/Preview";
import type { Profile } from "@bindings/Profile";
import type { Request } from "@bindings/Request";
import type { Rule } from "@bindings/Rule";
import type { RuleTest } from "@bindings/RuleTest";
import type { SeenApp } from "@bindings/SeenApp";
import type { Settings } from "@bindings/Settings";
import type { State } from "@bindings/State";
import { type Transport, transport as real } from "./transport";

type Method = Request["method"];
type Params<M extends Method> = Extract<Request, { method: M }> extends { params: infer P } ? P : undefined;

/** Results of the methods that return something. */
interface Results {
  load: Everything;
  saveProfile: Profile;
  deleteProfile: Library;
  undeleteProfile: Everything;
  render: Preview;
  setRules: Rule[];
  testRule: RuleTest;
  setApps: AppRef[];
  recentApps: SeenApp[];
  setSettings: Settings;
  setStartup: boolean;
  import: Library;
  erase: Everything;
}
type Result<M extends Method> = M extends keyof Results ? Results[M] : null;

export class EngineError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Event =
  | { event: "state"; data: State }
  | { event: "library"; data: Library }
  | { event: "open"; page: string | null }
  | { event: "quit" };

export interface Listener {
  onEvent(event: Event): void;
  onLost(): void;
}

export class Client {
  /** Never repeats after the page was loaded again, so a late answer to the old page finds nobody. */
  #next = Date.now();
  #waiting = new Map<number, { done: (value: unknown) => void; fail: (error: Error) => void }>();

  constructor(
    readonly listener: Listener,
    readonly transport: Transport = real,
  ) {}

  connect() {
    return this.transport.connect(
      (line) => this.#receive(line),
      () => {
        for (const w of this.#waiting.values()) w.fail(new EngineError("lost", "the engine has stopped"));
        this.#waiting.clear();
        this.listener.onLost();
      },
    );
  }

  call<M extends Method>(method: M, ...[params]: Params<M> extends undefined ? [] : [Params<M>]): Promise<Result<M>> {
    const id = this.#next++;
    return new Promise((done, fail) => {
      this.#waiting.set(id, { done: done as (value: unknown) => void, fail });
      this.transport.send(JSON.stringify({ id, method, params })).catch((error) => {
        this.#waiting.delete(id);
        fail(new EngineError("lost", String(error)));
      });
    });
  }

  #receive(line: string) {
    const message = JSON.parse(line);
    if (message.event) return this.listener.onEvent(message);
    const waiting = this.#waiting.get(message.id);
    if (!waiting) return;
    this.#waiting.delete(message.id);
    if (message.error) waiting.fail(new EngineError(message.error.code, message.error.message));
    else waiting.done(message.ok);
  }
}
