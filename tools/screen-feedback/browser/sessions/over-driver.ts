import { newIdAlsoOnPlainHttp } from "../../core/annotation.ts";
import { errorOf } from "../../core/asked.ts";
import type { Asked, Done, FromDocument, Names, Outcome, ToDocument } from "../../core/wire.ts";
import type { Around, SessionOfPage } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";
import { patienceFor } from "./patience.ts";

const quietMilliseconds = 1000;

interface Given extends Around {
  readonly version: number;
}
interface Waiting extends PromiseWithResolvers<Done> {
  readonly patience: ReturnType<typeof setTimeout>;
}

export function sessionOverDriver(
  { ask, hear: name }: Names,
  { version, isLate, connected, framed }: Given,
): SessionOfPage {
  const call = Reflect.get(globalThis, ask) as (text: string) => void;
  const open = new Map<string, Waiting>();
  const leaving = new Map<string, Blob>();

  function request(asked: Asked): Promise<Done> {
    const id = newIdAlsoOnPlainHttp();
    const outcome = Promise.withResolvers<Done>();
    const patience = setTimeout(() => connected(false), patienceFor(asked));
    open.set(id, { ...outcome, patience });
    call(JSON.stringify({ ...asked, request: id } satisfies FromDocument));
    return outcome.promise;
  }
  const { calls, listen, tell, heard } = sessionByAsking(request, quietMilliseconds);

  function settle(id: string, outcome: Outcome): void {
    const waiting = open.get(id);
    open.delete(id);
    clearTimeout(waiting?.patience);
    if (outcome.isDone) {
      waiting?.resolve(outcome);
    } else {
      waiting?.reject(errorOf(outcome));
    }
  }
  function take(told: ToDocument): void {
    connected(true);
    heard();
    switch (told.type) {
      case "push":
        tell(told.push);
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
    ...calls,
    open(hear, signal) {
      listen(hear, signal);
      const use = ({ target }: Event): void => {
        if (target === globalThis) {
          calls.used();
        }
      };
      addEventListener("focus", use, { capture: true, signal });
      request({ type: "open", isLate }).catch(() => undefined);
    },
    tellAction(action) {
      const request = newIdAlsoOnPlainHttp();
      call(JSON.stringify({ type: "acted", action, request } satisfies FromDocument));
    },
    tellTyped(words) {
      const request = newIdAlsoOnPlainHttp();
      call(JSON.stringify({ type: "typed", words, request } satisfies FromDocument));
    },
    async keepFile(id, { name, content }) {
      const file = await content;
      leaving.set(id, file.slice());
      try {
        const { size: bytes } = file;
        await request({ type: "keep-file", id, name, bytes });
      } finally {
        leaving.delete(id);
      }
    },
    contentOf: (id) => leaving.get(id),
    async readZoom() {
      const { content } = await request({ type: "zoom" });
      return content === undefined ? undefined : Number(content);
    },
    async readFile(id) {
      const { content } = await request({ type: "read-file", id });
      return content === undefined ? undefined : new Blob([Uint8Array.fromBase64(content)]);
    },
    async takePicture({ withMarks }) {
      const { content = "" } = await request({ type: "picture", withMarks });
      return new Blob([Uint8Array.fromBase64(content)], { type: "image/png" });
    },
  };
}
