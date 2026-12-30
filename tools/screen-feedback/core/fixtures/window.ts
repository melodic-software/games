import type { PersonSession, Snapshot, Storage } from "../contracts.ts";
import { openSession } from "../session.ts";
import { shownAfter } from "../snapshot.ts";

export async function openWithOneTab(storage: Storage) {
  const { openTab, agent } = await openSession(storage);
  return { openTab, agent, person: openTab() };
}

/** What a window shows that knows only what it was told. */
export function windowIn(
  tab: PersonSession,
  signal = new AbortController().signal,
): () => Snapshot {
  let shown: Snapshot | undefined;
  tab.open((push) => {
    shown = push.type === "snapshot" ? push.snapshot : shown && shownAfter(shown, push);
  }, signal);
  return () => {
    if (!shown) {
      throw new Error("The window was told nothing.");
    }
    return shown;
  };
}
