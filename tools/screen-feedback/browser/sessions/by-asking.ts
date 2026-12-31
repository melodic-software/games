import type { AskedOfPage } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import type { DocumentSession } from "../../core/wire.ts";

type OfFiles = "keepFile" | "readFile" | "takePicture";
type Hear = (push: Push) => void;

interface Asking {
  readonly calls: Omit<DocumentSession, "open" | OfFiles>;
  listen(hear: Hear, signal: AbortSignal): void;
  tell(push: Push): void;
}

export function sessionByAsking(ask: (asked: AskedOfPage) => Promise<unknown>): Asking {
  const listeners = new Set<Hear>();
  let toolsAsked = 0;
  const act = async (asked: AskedOfPage): Promise<void> => void (await ask(asked));
  const say = (asked: AskedOfPage): void => void act(asked).catch(() => undefined);

  function tellAll(push: Push): void {
    for (const hear of listeners) {
      hear(push);
    }
  }
  async function useTool(tool: string | undefined): Promise<void> {
    const chosen = { type: "tool", ...(tool !== undefined && { tool }) } as const;
    toolsAsked += 1;
    tellAll(chosen);
    await act(chosen).catch(() => undefined);
    toolsAsked -= 1;
  }
  return {
    listen(hear, signal) {
      listeners.add(hear);
      signal.addEventListener("abort", () => listeners.delete(hear), { once: true });
    },
    tell(push) {
      if (push.type !== "tool" || toolsAsked === 0) {
        tellAll(push);
      }
    },
    calls: {
      used: () => say({ type: "used" }),
      check: () => say({ type: "check" }),
      setWriting: (writing) => say({ type: "writing", ...(writing && { writing }) }),
      useTool: (tool) => void useTool(tool),
      passMark: (made) => say({ type: "mark", made }),
      passMoved: (moved) => act({ type: "moved", moved }),
      passFrameMoved: () => say({ type: "frame-moved" }),
      passStyle: (shown) => say({ type: "style", shown }),
      passPlaces: (places) => say({ type: "places", places }),
      goTo: (target) => say({ type: "go-to", target }),
      set: (name, value) => act({ type: "set", name, value }),
      keep: (item) => act({ type: "keep", item }),
      drop: (id) => act({ type: "drop", id }),
      send: (ids) => act({ type: "send", ids }),
    },
  };
}
