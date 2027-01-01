import type { AskedOfPage, Found } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import type { Edit } from "../../core/edit.ts";
import { shownAfter } from "../../core/session-state.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { watchSilence } from "./watch-silence.ts";

type OfFiles = "keepFile" | "readFile" | "takePicture";
type Hear = (push: Push) => void;
type ToldHere = Extract<Push, { type: "editor" | "tool" }>;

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
  const toldHere = new Map<Push["type"], ToldHere>();
  let changesAsked = 0;
  let heldSettings: Push | undefined;
  const act = async (asked: AskedOfPage): Promise<void> => void (await ask(asked));
  const say = (asked: AskedOfPage): void => void act(asked).catch(() => undefined);

  function tellAll(push: Push): void {
    for (const hear of listeners) {
      hear(push);
    }
  }
  async function untilAnswered(push: ToldHere, asked: AskedOfPage): Promise<void> {
    toldHere.set(push.type, push);
    await act(asked).catch(() => undefined);
    if (toldHere.get(push.type) === push) {
      toldHere.delete(push.type);
    }
  }
  async function change(asked: AskedOfPage): Promise<Found["theme"]> {
    changesAsked += 1;
    try {
      return (await ask(asked)).theme;
    } finally {
      changesAsked -= 1;
      if (changesAsked === 0 && heldSettings) {
        tellAll(heldSettings);
        heldSettings = undefined;
      }
    }
  }
  function useTool(tool: string | undefined): void {
    const chosen = { type: "tool", ...(tool !== undefined && { tool }) } as const;
    void untilAnswered(chosen, chosen);
    tellAll(chosen);
  }
  function setWriting(writing: Edit | undefined): void {
    const given = writing && { writing };
    const push = { type: "editor", ...given } as const;
    void untilAnswered(push, { type: "writing", ...given });
    queueMicrotask(() => tellAll(push));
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
      if (push.type === "session-state") {
        const sessionState = [...toldHere.values()].reduce(shownAfter, push.sessionState);
        heldSettings = undefined;
        tellAll({ ...push, sessionState });
      } else if (push.type === "settings" && changesAsked > 0) {
        heldSettings = push;
      } else if (!toldHere.has(push.type)) {
        tellAll(push);
      }
    },
    calls: {
      used: () => say({ type: "used" }),
      setWriting,
      setUnsaved: (unsaved) => say({ type: "unsaved", unsaved }),
      useTool,
      tellAction: (action) => say({ type: "acted", action }),
      hide: (comments) => say({ type: "hide", comments }),
      filter: (filter) => say({ type: "filter", filter }),
      sort: (sorting) => say({ type: "sorting", sorting }),
      tellSeen: (comment, time) => act({ type: "seen", comment, time }),
      passMark: (made) => say({ type: "mark", made }),
      passMoved: (moved) => act({ type: "moved", moved }),
      passPlaces: (places) => say({ type: "places", places }),
      pass: (push) => say({ type: "pass", push }),
      set: (name, value) => change({ type: "set", name, value }),
      changeThemes: (one) => change({ type: "themes", change: one }),
      keep: (edit) => act({ type: "keep", edit }),
      drop: (edit) => act({ type: "drop", edit }),
      send: (ids) => act({ type: "send", ids }),
      withdraw: (id) => act({ type: "withdraw", id }),
      clear: () => act({ type: "clear" }),
    },
  };
}
