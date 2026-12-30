import { errorIn } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import type {
  Asked,
  DocumentSession,
  FromDocument,
  Names,
  Outcome,
  ToDocument,
} from "../../core/wire.ts";
import type { Around } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";

const patienceMilliseconds = 3000;

interface Given extends Around {
  readonly version: number;
}
interface Waiting extends PromiseWithResolvers<void> {
  readonly patience: ReturnType<typeof setTimeout>;
}

/** The session of the person, reached through the program that opened the page. */
export function sessionOverDriver(
  { ask, hear: name }: Names,
  { version, isLate, connected, framed }: Given,
): DocumentSession {
  const call = Reflect.get(globalThis, ask) as (text: string) => void;
  const open = new Map<number, Waiting>();
  const listeners = new Set<(push: Push) => void>();
  let last = 0;

  // Why: the program may have been stopped, and nothing else tells the page. It may also only be slow, so the request stays open.
  function request(asked: Asked): Promise<void> {
    last += 1;
    const outcome = Promise.withResolvers<void>();
    const patience = setTimeout(() => connected(false), patienceMilliseconds);
    open.set(last, { ...outcome, patience });
    call(JSON.stringify({ ...asked, request: last } satisfies FromDocument));
    return outcome.promise;
  }
  const asking = sessionByAsking(request);

  function settle(number: number, outcome: Outcome): void {
    const waiting = open.get(number);
    open.delete(number);
    clearTimeout(waiting?.patience);
    const error = errorIn(outcome);
    if (error) {
      waiting?.reject(error);
    } else {
      waiting?.resolve();
    }
  }
  function take(told: ToDocument): void {
    connected(true);
    switch (told.type) {
      case "push":
        for (const hear of listeners) {
          hear(told.push);
        }
        return;
      case "frame":
        framed(told.scope);
        return;
      case "outcome":
        settle(told.request, told.outcome);
    }
  }
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value(text: string): number {
      take(JSON.parse(text));
      return version;
    },
  });

  return {
    ...asking,
    open(hear, signal) {
      listeners.add(hear);
      signal.addEventListener("abort", () => listeners.delete(hear), {
        once: true,
      });
      const use = ({ target }: Event): void => {
        if (target === globalThis) {
          asking.used();
        }
      };
      addEventListener("focus", use, { capture: true, signal });
      request({ type: "open", isLate }).catch(() => undefined);
    },
  };
}
