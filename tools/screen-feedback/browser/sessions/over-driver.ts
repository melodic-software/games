import { newIdAlsoOnPlainHttp } from "../../core/annotation.ts";
import type { Push } from "../../core/contracts.ts";
import { Refused } from "../../core/refused.ts";
import { shownAfter } from "../../core/session-state.ts";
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
const patienceForFileMilliseconds = 30_000;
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

export function sessionOverDriver(
  { ask, hear: name }: Names,
  { version, isLate, connected, framed }: Given,
): DocumentSession & Pick<ToolInPage, "contentOf"> {
  const call = Reflect.get(globalThis, ask) as (text: string) => void;
  const open = new Map<string, Waiting>();
  const listeners = new Set<(push: Push) => void>();
  const leaving = new Map<string, Blob>();
  let toolAsked: Extract<Push, { type: "tool" }> | undefined;

  function request(asked: Asked, milliseconds = patienceMilliseconds): Promise<Done> {
    const id = newIdAlsoOnPlainHttp();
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
  function hearAll(push: Push): void {
    for (const hear of listeners) {
      hear(push);
    }
  }
  async function useTool(tool: string | undefined): Promise<void> {
    const chosen = { type: "tool", ...(tool !== undefined && { tool }) } as const;
    toolAsked = chosen;
    hearAll(chosen);
    await request(chosen).catch(() => undefined);
    if (toolAsked === chosen) {
      toolAsked = undefined;
    }
  }
  function hearPush(push: Push): void {
    if (toolAsked && push.type === "session-state") {
      hearAll({ ...push, sessionState: shownAfter(push.sessionState, toolAsked) });
    } else if (!toolAsked || push.type !== "tool") {
      hearAll(push);
    }
  }
  function take(told: ToDocument): void {
    connected(true);
    switch (told.type) {
      case "push":
        hearPush(told.push);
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
    useTool: (tool) => void useTool(tool),
    tellAction(action) {
      const request = newIdAlsoOnPlainHttp();
      call(JSON.stringify({ type: "acted", action, request } satisfies FromDocument));
    },
    hide: (comments) => say({ type: "hide", comments }),
    passMark: (made) => say({ type: "mark", made }),
    passMoved: async (moved) => void (await request({ type: "moved", moved })),
    passFrameMoved: () => say({ type: "frame-moved" }),
    passStyle: (shown) => say({ type: "style", shown }),
    passPlaces: (places) => say({ type: "places", places }),
    goTo: (target) => say({ type: "go-to", target }),
    openComment: (comment) => say({ type: "open-comment", comment }),
    set: async (name, value) => void (await request({ type: "set", name, value })),
    keep: async (edit) => void (await request({ type: "keep", edit })),
    drop: async (edit) => void (await request({ type: "drop", edit })),
    send: async (ids) => void (await request({ type: "send", ids })),
    withdraw: async (id) => void (await request({ type: "withdraw", id })),
    clear: async () => void (await request({ type: "clear" })),
    async keepFile(id, { name, content }) {
      const file = await content;
      leaving.set(id, file.slice());
      try {
        const { size: bytes } = file;
        await request({ type: "keep-file", id, name, bytes }, patienceForFileMilliseconds);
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
    async takePicture(withMarks) {
      const { content = "" } = await request(
        { type: "picture", withMarks },
        patienceForPictureMilliseconds,
      );
      return new Blob([Uint8Array.fromBase64(content)], { type: "image/png" });
    },
  };
}
