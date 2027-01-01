import type { AskedOfPage, Found } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import type { Edit } from "../../core/edit.ts";
import { shownAfter } from "../../core/session-state.ts";
import { type Settings, withSetting } from "../../core/settings.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { watchSilence } from "./watch-silence.ts";

type OfFiles = "keepFile" | "readFile" | "takePicture";
type Hear = (push: Push) => void;
type Chosen = Extract<Push, { type: "filter" | "hidden" | "sorting" | "tool" }>;
type ToldHere = Chosen | Extract<Push, { type: "editor" }>;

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
  let settingsAsked: readonly (readonly [name: string, value: unknown])[] = [];
  let settingsStored: Settings | undefined;
  let changesAsked = 0;
  let areSettingsOld = false;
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
  const withAsked = (stored: Settings): Settings =>
    settingsAsked.reduce((now, [name, value]) => withSetting(now, name, value), stored);
  function showSettings(): void {
    if (settingsStored) {
      tellAll({ type: "settings", settings: withAsked(settingsStored) });
    }
  }
  function settle(): void {
    if (changesAsked === 0) {
      settingsAsked = [];
      if (areSettingsOld) {
        areSettingsOld = false;
        showSettings();
      }
    }
  }
  async function change(asked: AskedOfPage): Promise<Found["theme"]> {
    changesAsked += 1;
    try {
      return (await ask(asked)).theme;
    } catch (error) {
      areSettingsOld = true;
      throw error;
    } finally {
      changesAsked -= 1;
      settle();
    }
  }
  function set(name: string, value: unknown): Promise<Found["theme"]> {
    settingsAsked = [...settingsAsked, [name, value]];
    if (settingsStored) {
      queueMicrotask(showSettings);
    }
    return change({ type: "set", name, value });
  }
  function choose(chosen: Chosen, asked: AskedOfPage): void {
    void untilAnswered(chosen, asked);
    tellAll(chosen);
  }
  function useTool(tool: string | undefined): void {
    const chosen = { type: "tool", ...(tool !== undefined && { tool }) } as const;
    choose(chosen, chosen);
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
        const shown = [...toldHere.values()].reduce(shownAfter, push.sessionState);
        settingsStored = shown.settings;
        areSettingsOld = false;
        tellAll({ ...push, sessionState: { ...shown, settings: withAsked(shown.settings) } });
      } else if (push.type === "settings") {
        settingsStored = push.settings;
        areSettingsOld = true;
        settle();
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
      hide: (comments) =>
        choose({ type: "hidden", hiddenComments: comments }, { type: "hide", comments }),
      filter: (filter) => choose({ type: "filter", filter }, { type: "filter", filter }),
      sort: (sorting) => choose({ type: "sorting", sorting }, { type: "sorting", sorting }),
      tellSeen: (comment, time) => act({ type: "seen", comment, time }),
      passMark: (made) => say({ type: "mark", made }),
      passMoved: (moved) => act({ type: "moved", moved }),
      passPlaces: (places) => say({ type: "places", places }),
      pass: (push) => say({ type: "pass", push }),
      set,
      changeThemes: (one) => change({ type: "themes", change: one }),
      keep: (edit) => act({ type: "keep", edit }),
      drop: (edit) => act({ type: "drop", edit }),
      send: (ids) => act({ type: "send", ids }),
      withdraw: (id) => act({ type: "withdraw", id }),
      clear: () => act({ type: "clear" }),
    },
  };
}
