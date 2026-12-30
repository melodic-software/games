import { newId, timeNow } from "../../core/annotation.ts";
import { act } from "../../core/asked.ts";
import type { PersonSession } from "../../core/contracts.ts";
import type { Comment, Reply, Snapshot } from "../../core/generated/feedback-log.ts";
import type { Asked, DocumentSession } from "../../core/wire.ts";
import { addressHere } from "../surface/describe.ts";
import { sessionByAsking } from "./by-asking.ts";

/**
 * The session of the person, in the page itself. The tool has to be there before the page, and does
 * not wait for the storage: what it asks for meanwhile is done in the same order afterwards.
 */
export function sessionInPage(
  opened: Promise<PersonSession>,
  version: string | undefined,
): DocumentSession {
  const snapshots = new Map<string, Snapshot>();

  // Why: a comment can wait until there is a newer version of the page, so it says what it is about.
  function withSnapshot(item: Comment | Reply): Comment | Reply {
    if (item.motivation !== "commenting" || item.target.some(({ state }) => state)) {
      return item;
    }
    const [first, ...others] = item.target;
    const state = snapshots.getOrInsertComputed(item.id, () => snapshotNow(version));
    return { ...item, target: [{ ...first, state }, ...others] };
  }
  async function ask(asked: Asked): Promise<void> {
    const person = await opened;
    switch (asked.type) {
      case "open":
      case "used":
      case "check":
        return;
      case "mark":
        return person.passMark(asked.made);
      case "moved":
        return person.passMoved(asked.moved);
      case "keep":
        return person.keep(withSnapshot(asked.item));
      default:
        return act(person, asked);
    }
  }
  return {
    ...sessionByAsking(ask),
    open: (hear, signal) => void opened.then((person) => person.open(hear, signal)),
  };
}

const snapshotNow = (version: string | undefined): Snapshot => ({
  type: "TimeState",
  id: newId(),
  sourceDate: timeNow(),
  "sf:snapshot": {
    address: addressHere(),
    ...(version !== undefined && { version }),
    window: { width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio },
  },
});
