import type { Push } from "../../core/contracts.ts";
import { Refused } from "../../core/refused.ts";
import type { DocumentSession, FromDocument, Names, ToDocument } from "../../core/wire.ts";

type Numbered = Extract<FromDocument, { request: number }>;
type WithoutNumber<One> = One extends unknown ? Omit<One, "request"> : never;

/** The session of the person, reached through the program that opened the page. */
export function sessionOverDriver({ ask, hear: name }: Names, leave: () => void): DocumentSession {
  const call = Reflect.get(globalThis, ask) as (text: string) => void;
  const say = (asked: FromDocument): void => call(JSON.stringify(asked));
  const open = new Map<number, PromiseWithResolvers<void>>();
  const listeners = new Set<(push: Push) => void>();
  let last = 0;

  function request(asked: WithoutNumber<Numbered>): Promise<void> {
    last += 1;
    const outcome = Promise.withResolvers<void>();
    open.set(last, outcome);
    say({ ...asked, request: last } as Numbered);
    return outcome.promise;
  }
  function take(told: ToDocument): void {
    switch (told.type) {
      case "push":
        for (const hear of listeners) {
          hear(told.push);
        }
        return;
      case "leave":
        leave();
        return;
      case "outcome": {
        const { request: number, outcome } = told;
        const waiting = open.get(number);
        open.delete(number);
        if (outcome.isDone) {
          waiting?.resolve();
        } else {
          const { refused } = outcome;
          waiting?.reject(
            refused ? new Refused(refused.reason, refused.about) : new Error("It was not stored."),
          );
        }
      }
    }
  }
  Object.defineProperty(globalThis, name, {
    value: (text: string) => take(JSON.parse(text)),
  });
  addEventListener("focus", ({ target }) => target === globalThis && say({ type: "used" }), true);

  return {
    open(hear, signal) {
      listeners.add(hear);
      signal.addEventListener("abort", () => listeners.delete(hear), {
        once: true,
      });
      say({ type: "open" });
    },
    openEditor(signal) {
      say({ type: "open-editor" });
      signal.addEventListener("abort", () => say({ type: "close-editor" }), {
        once: true,
      });
    },
    useTool: (tool) => say({ type: "tool", ...(tool !== undefined && { tool }) }),
    passMark: (made) => say({ type: "mark", made }),
    keep: (item) => request({ type: "keep", item }),
    drop: (id) => request({ type: "drop", id }),
    send: (ids) => request({ type: "send", ids }),
  };
}
