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
  ToolInPage,
} from "../../core/wire.ts";

const patienceMilliseconds = 3000;
// Why: a large file takes a second from a browser of Windows, and longer from a slow one.
const patienceForFileMilliseconds = 30_000;
// Why: a picture waits for those before it, and each of them may take its whole time.
const patienceForPictureMilliseconds = 30_000;

interface Given {
  readonly version: number;
  readonly isLate: boolean;
  readonly connected: (isConnected: boolean) => void;
  readonly framed: (scope: FramesAround) => void;
}
type Done = Extract<Outcome, { isDone: true }>;
interface Waiting extends PromiseWithResolvers<Done> {
  readonly patience: ReturnType<typeof setTimeout>;
}

/** The session of the person, reached through the program that opened the page. */
export function sessionOverDriver(
  { ask, hear: name }: Names,
  { version, isLate, connected, framed }: Given,
): DocumentSession & Pick<ToolInPage, "contentOf"> {
  const call = Reflect.get(globalThis, ask) as (text: string) => void;
  const open = new Map<string, Waiting>();
  const listeners = new Set<(push: Push) => void>();
  const leaving = new Map<string, Blob>();

  // Why: the program may have been stopped, and nothing else tells the page. It may also only be slow, so the request stays open.
  function request(asked: Asked, milliseconds = patienceMilliseconds): Promise<Done> {
    // Why: an outcome can reach the next version of the tool, and must not count for what that one asked.
    const id = newId();
    const outcome = Promise.withResolvers<Done>();
    const patience = setTimeout(() => connected(false), milliseconds);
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
      waiting?.resolve(outcome);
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
    useTool: (tool) => say({ type: "tool", ...(tool !== undefined && { tool }) }),
    passMark: (made) => say({ type: "mark", made }),
    passMoved: async (moved) => void (await request({ type: "moved", moved })),
    passFrameMoved: () => say({ type: "frame-moved" }),
    passStyle: (shown) => say({ type: "style", shown }),
    passPlaces: (places) => say({ type: "places", places }),
    goTo: (target) => say({ type: "go-to", target }),
    set: async (name, value) => void (await request({ type: "set", name, value })),
    keep: async (item) => void (await request({ type: "keep", item })),
    drop: async (id) => void (await request({ type: "drop", id })),
    send: async (ids) => void (await request({ type: "send", ids })),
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
    async takePicture(withMarks) {
      const { content = "" } = await request(
        { type: "picture", withMarks },
        patienceForPictureMilliseconds,
      );
      return new Blob([Uint8Array.fromBase64(content)], { type: "image/png" });
    },
  };
}
