import type { PersonSession, SessionState, Storage } from "../contracts.ts";
import { contentOf } from "../edit.ts";
import type { Comment, Reply } from "../generated/feedback-log.ts";
import { emptyState, merge, newestSent } from "../log.ts";
import { openSettings, type SettingsPlace } from "../open-settings.ts";
import { openSession, type Reader } from "../session.ts";
import { shownAfter } from "../session-state.ts";
import { type Given, withValue } from "../settings.ts";

function memorySettings(): SettingsPlace {
  const given: Record<string, Given> = {};
  return {
    read: () => ({ given: { ...given }, mistakes: [] }),
    keep(layer, name, value) {
      given[layer] = withValue(given[layer] ?? {}, name, value);
    },
  };
}

export async function openWithOneTab(storage: Storage, reader?: Reader) {
  const settings = openSettings(memorySettings());
  const session = await openSession(storage, settings, reader);
  const openTab = (closed = new AbortController().signal): PersonSession => session.openTab(closed);
  return { openTab, agent: session.agent, settings, person: whoSeesAll(openTab()) };
}

function whoSeesAll(tab: PersonSession) {
  function shown(): SessionState {
    const end = new AbortController();
    const now = windowIn(tab, end.signal);
    end.abort();
    return now();
  }
  const stored = (item: Comment | Reply): Comment | Reply | undefined => {
    const { unsent, events } = shown();
    return unsent.find(({ id }) => id === item.id) ?? newestSent(merge(emptyState, events), item);
  };
  return {
    ...tab,
    keep(item: Comment | Reply): Promise<void> {
      const basedOn = contentOf(stored(item));
      return tab.keep({ item, ...(basedOn !== undefined && { basedOn }) });
    },
    async drop(id: string): Promise<void> {
      const item = shown().unsent.find((one) => one.id === id);
      await (item && tab.drop({ item }));
    },
  };
}
export type Person = ReturnType<typeof whoSeesAll>;

export function windowIn(
  tab: Pick<PersonSession, "open">,
  signal = new AbortController().signal,
): () => SessionState {
  let shown: SessionState | undefined;
  tab.open((push) => {
    shown = push.type === "session-state" ? push.sessionState : shown && shownAfter(shown, push);
  }, signal);
  return () => {
    if (!shown) {
      throw new Error("The window was told nothing.");
    }
    return shown;
  };
}
