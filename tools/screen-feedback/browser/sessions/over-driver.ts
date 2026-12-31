import { newId } from "../../core/annotation.ts";
import type { Push } from "../../core/contracts.ts";
import { Refused } from "../../core/refused.ts";
import type {
  Asked,
  DocumentSession,
  FramesAround,
  FromDocument,
  Names,
  Outcome,
  ToDocument,
} from "../../core/wire.ts";

const patienceMilliseconds = 3000;

interface Given {
  readonly version: number;
  readonly isLate: boolean;
  readonly connected: (isConnected: boolean) => void;
  readonly framed: (scope: FramesAround) => void;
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
  const open = new Map<string, Waiting>();
  const listeners = new Set<(push: Push) => void>();

  // Why: the program may have been stopped, and nothing else tells the page. It may also only be slow, so the request stays open.
  function request(asked: Asked): Promise<void> {
    // Why: an outcome can reach the next version of the tool, and must not count for what that one asked.
    const id = newId();
    const outcome = Promise.withResolvers<void>();
    const patience = setTimeout(() => connected(false), patienceMilliseconds);
    open.set(id, { ...outcome, patience });
    call(JSON.stringify({ ...asked, request: id } satisfies FromDocument));
    return outcome.promise;
  }
  const say = (asked: Asked): void => void request(asked).catch(() => undefined);

  const used = (): void => say({ type: "used" });

  function settle(id: string, outcome: Outcome): void {
    const waiting = open.get(id);
    open.delete(id);
    clearTimeout(waiting?.patience);
    if (outcome.isDone) {
      waiting?.resolve();
    } else {
      const { refused } = outcome;
      waiting?.reject(
        refused ? new Refused(refused.reason, refused.about) : new Error("It was not stored."),
      );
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
    open(hear, signal) {
      listeners.add(hear);
      signal.addEventListener("abort", () => listeners.delete(hear), {
        once: true,
      });
      const use = ({ target }: Event): void => {
        if (target === globalThis) {
          used();
        }
      };
      addEventListener("focus", use, { capture: true, signal });
      say({ type: "open", isLate });
    },
    used,
    check: () => say({ type: "check" }),
    setWriting: (writing) => say({ type: "writing", ...(writing && { writing }) }),
    setUnsaved: (unsaved) => say({ type: "unsaved", unsaved }),
    useTool: (tool) => say({ type: "tool", ...(tool !== undefined && { tool }) }),
    passMark: (made) => say({ type: "mark", made }),
    passMoved: (moved) => request({ type: "moved", moved }),
    passFrameMoved: () => say({ type: "frame-moved" }),
    passStyle: (shown) => say({ type: "style", shown }),
    passPlaces: (places) => say({ type: "places", places }),
    goTo: (target) => say({ type: "go-to", target }),
    set: (name, value) => request({ type: "set", name, value }),
    keep: (edit) => request({ type: "keep", edit }),
    drop: (edit) => request({ type: "drop", edit }),
    send: (ids) => request({ type: "send", ids }),
    withdraw: (id) => request({ type: "withdraw", id }),
    clear: () => request({ type: "clear" }),
  };
}
