import type { PersonSession, Push, Snapshot, Storage } from "../contracts.ts";
import { openSession } from "../session.ts";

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
function shownAfter(shown: Snapshot, push: Exclude<Push, { type: "snapshot" }>): Snapshot {
  const without = (dropped: string) => shown.unsent.filter(({ id }) => id !== dropped);
  switch (push.type) {
    case "fact":
      return { ...shown, facts: [...shown.facts, push.fact] };
    case "kept":
      return { ...shown, unsent: [...without(push.item.id), push.item] };
    case "dropped":
      return { ...shown, unsent: without(push.id) };
    case "numbered":
      return { ...shown, numberedComments: [...shown.numberedComments, push.comment] };
    case "presence":
      return { ...shown, presence: push.presence };
    case "editor":
      return { ...shown, isEditorOpen: push.isOpen };
    case "actions":
      return { ...shown, actions: push.actions };
    case "mark":
      return shown;
  }
}
