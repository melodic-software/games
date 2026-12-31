import type { PersonSession, SessionState, Storage } from "../contracts.ts";
import { memorySettings } from "../memory-storage.ts";
import { openSettings } from "../open-settings.ts";
import { openSession, type Reader } from "../session.ts";
import { shownAfter } from "../session-state.ts";

export async function openWithOneTab(storage: Storage, reader?: Reader) {
  const settings = openSettings(memorySettings());
  const session = await openSession(storage, settings, reader);
  const openTab = (closed = new AbortController().signal): PersonSession => session.openTab(closed);
  return { openTab, agent: session.agent, settings, person: openTab() };
}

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
