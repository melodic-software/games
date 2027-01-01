import type { AskedOfPage, Found } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import { shownAfter } from "../../core/session-state.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { watchSilence } from "./watch-silence.ts";

type OfFiles = "keepFile" | "readFile" | "takePicture";
type Hear = (push: Push) => void;

interface Asking {
  readonly calls: Omit<DocumentSession, "open" | OfFiles>;
  listen(hear: Hear, signal: AbortSignal): void;
  tell(push: Push): void;
  heard(): void;
}

export function sessionByAsking(
  ask: (asked: AskedOfPage) => Promise<Found>,
  quietMilliseconds?: number,
): Asking {
  const listeners = new Set<Hear>();
  let heard = (): void => undefined;
  let toolAsked: Extract<Push, { type: "tool" }> | undefined;
  const act = async (asked: AskedOfPage): Promise<void> => void (await ask(asked));
  const say = (asked: AskedOfPage): void => void act(asked).catch(() => undefined);

  function tellAll(push: Push): void {
    for (const hear of listeners) {
      hear(push);
    }
  }
  async function useTool(tool: string | undefined): Promise<void> {
    const chosen = { type: "tool", ...(tool !== undefined && { tool }) } as const;
    toolAsked = chosen;
    tellAll(chosen);
    await act(chosen).catch(() => undefined);
    if (toolAsked === chosen) {
      toolAsked = undefined;
    }
  }
  return {
    heard: () => heard(),
    listen(hear, signal) {
      listeners.add(hear);
      if (quietMilliseconds !== undefined && window === top) {
        const check = (): void => say({ type: "check" });
        heard = watchSilence({ check, quietMilliseconds, signal });
      }
      signal.addEventListener("abort", () => listeners.delete(hear), { once: true });
    },
    tell(push) {
      if (toolAsked && push.type === "session-state") {
        tellAll({ ...push, sessionState: shownAfter(push.sessionState, toolAsked) });
      } else if (!toolAsked || push.type !== "tool") {
        tellAll(push);
      }
    },
    calls: {
      used: () => say({ type: "used" }),
      setWriting: (writing) => say({ type: "writing", ...(writing && { writing }) }),
      setUnsaved: (unsaved) => say({ type: "unsaved", unsaved }),
      useTool: (tool) => void useTool(tool),
      tellAction: (action) => say({ type: "acted", action }),
      hide: (comments) => say({ type: "hide", comments }),
      filter: (filter) => say({ type: "filter", filter }),
      tellSeen: (comment, time) => act({ type: "seen", comment, time }),
      passMark: (made) => say({ type: "mark", made }),
      passMoved: (moved) => act({ type: "moved", moved }),
      passFrameMoved: () => say({ type: "frame-moved" }),
      passStyle: (shown) => say({ type: "style", shown }),
      passPlaces: (places) => say({ type: "places", places }),
      goTo: (target) => say({ type: "go-to", target }),
      openComment: (comment) => say({ type: "open-comment", comment }),
      set: async (name, value) => (await ask({ type: "set", name, value })).theme,
      changeThemes: async (change) => (await ask({ type: "themes", change })).theme,
      keep: (edit) => act({ type: "keep", edit }),
      drop: (edit) => act({ type: "drop", edit }),
      send: (ids) => act({ type: "send", ids }),
      withdraw: (id) => act({ type: "withdraw", id }),
      clear: () => act({ type: "clear" }),
    },
  };
}
