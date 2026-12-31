import { newIdAlsoOnPlainHttp } from "../../core/annotation.ts";
import { errorOf } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import type { Asked, Done, FromDocument, Names, Outcome, ToDocument } from "../../core/wire.ts";
import type { Around, SessionOfPage } from "../open-feedback.ts";
import { sessionByAsking } from "./by-asking.ts";

const patienceMilliseconds = 3000;
// Why: a large file takes a second from a browser of Windows, and longer from a slow one.
const patienceForFileMilliseconds = 30_000;
// Why: a picture waits for those before it, and each of them may take its whole time.
const patienceForPictureMilliseconds = 30_000;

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
  const listeners = new Set<(push: Push) => void>();
  const leaving = new Map<string, Blob>();

  function request(asked: Asked, milliseconds = patienceMilliseconds): Promise<Done> {
    const id = newIdAlsoOnPlainHttp();
    const outcome = Promise.withResolvers<Done>();
    const patience = setTimeout(() => connected(false), milliseconds);
    open.set(id, { ...outcome, patience });
    call(JSON.stringify({ ...asked, request: id } satisfies FromDocument));
    return outcome.promise;
  }
  const asking = sessionByAsking(request);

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
    async keepFile(id, { name, content }) {
      const file = await content;
      // Why: of a file with a text type the browser hands over text, not bytes. A slice has no type.
      leaving.set(id, file.slice());
      try {
        const { size: bytes } = file;
        await request({ type: "keep-file", id, name, bytes }, patienceForFileMilliseconds);
      } finally {
        leaving.delete(id);
      }
    },
    contentOf: (id) => leaving.get(id),
    async readFile(id) {
      const { content } = await request({ type: "read-file", id });
      return content === undefined ? undefined : new Blob([Uint8Array.fromBase64(content)]);
    },
    async takePicture({ withMarks }) {
      const { content = "" } = await request(
        { type: "picture", withMarks },
        patienceForPictureMilliseconds,
      );
      return new Blob([Uint8Array.fromBase64(content)], { type: "image/png" });
    },
  };
}
