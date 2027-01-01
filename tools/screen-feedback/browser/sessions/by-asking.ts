import type { AskedOfPage, Found } from "../../core/asked.ts";
import { collapsedHere } from "../../core/collapsed-here.ts";
import type { Push } from "../../core/contracts.ts";
import type { Edit } from "../../core/edit.ts";
import { shownAfter } from "../../core/session-state.ts";
import { isRecord, type Settings, withSetting } from "../../core/settings.ts";
import type { Choice, DocumentSession } from "../../core/wire.ts";
import { watchSilence } from "./watch-silence.ts";

type OfFiles = "keepFile" | "readFile" | "takePicture";
type Hear = (push: Push) => void;
type Shown = Exclude<Choice, { type: "set" }> | Extract<AskedOfPage, { type: "tool" }>;
type ToldHere = Extract<Push, { type: "editor" | "filter" | "hidden" | "sorting" | "tool" }>;

const saysCollapsed = (value: unknown): boolean =>
  value === undefined || (isRecord(value) && "isCollapsed" in value);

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
  const onlyHere = new Map<string, unknown>();
  let settingsStored: Settings | undefined;
  let changesAsked = 0;
  const unanswered = new Set<Choice>();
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
    [...onlyHere, ...settingsAsked].reduce(
      (now, [name, value]) => withSetting(now, name, value),
      stored,
    );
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
      const { theme } = await ask(asked);
      if (asked.type === "set" && saysCollapsed(asked.value)) {
        onlyHere.delete(asked.name);
      }
      return theme;
    } catch (error) {
      areSettingsOld = true;
      if (asked.type === "set" && collapsedHere(asked.value, error) !== undefined) {
        onlyHere.set(asked.name, asked.value);
      }
      throw error;
    } finally {
      changesAsked -= 1;
      settle();
    }
  }
  async function set(name: string, value: unknown): Promise<Found["theme"]> {
    const asked = { type: "set", name, value } as const;
    settingsAsked = [...settingsAsked, [name, value]];
    unanswered.add(asked);
    if (settingsStored) {
      queueMicrotask(showSettings);
    }
    try {
      return await change(asked);
    } finally {
      unanswered.delete(asked);
    }
  }
  async function show(asked: Shown): Promise<void> {
    const push = pushOf(asked);
    const answered = untilAnswered(push, asked);
    tellAll(push);
    if (asked.type !== "tool") {
      unanswered.add(asked);
      await answered;
      unanswered.delete(asked);
    }
  }
  const choose = (asked: Shown): void => void show(asked);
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
      useTool: (tool) => choose({ type: "tool", ...(tool !== undefined && { tool }) }),
      tellBreadcrumb: (breadcrumb) => say({ type: "breadcrumb", breadcrumb }),
      hide: (comments) => choose({ type: "hide", comments }),
      filter: (filter) => choose({ type: "filter", filter }),
      sort: (sorting) => choose({ type: "sorting", sorting }),
      unanswered: () => [...unanswered],
      askAgain(choices) {
        for (const asked of choices) {
          if (asked.type === "set") {
            void set(asked.name, asked.value).catch(() => undefined);
          } else {
            choose(asked);
          }
        }
      },
      markRead: (comment, time) => act({ type: "read", comment, time }),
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

const pushOf = (asked: Shown): ToldHere =>
  asked.type === "hide" ? { type: "hidden", hiddenComments: asked.comments } : asked;
