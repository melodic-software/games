import type { PersonSession, SessionState, Storage } from "../contracts.ts";
import { memorySettings } from "../memory-storage.ts";
import { openSettings } from "../open-settings.ts";
import { openSession } from "../session.ts";
import { shownAfter } from "../session-state.ts";

export async function openWithOneTab(
  storage: Storage,
  limits?: { readonly itemsInBatch?: number },
) {
  const settings = openSettings(memorySettings());
  const { openTab, agent } = await openSession(storage, settings, limits);
  return { openTab, agent, settings, person: openTab() };
}

/** What a window shows that knows only what it was told. */
export function windowIn(
  tab: PersonSession,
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
