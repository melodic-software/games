import { emptyState, merge } from "../../core/log.ts";
import { waitingBatches } from "../../core/query.ts";
import type { Intake } from "../deliveries/intake.ts";
import { indexedDbStorage } from "./indexed-db.ts";

export const storageNameOf = (intake: Intake): string =>
  [
    "screen-feedback-2",
    intake.repository,
    ...(intake.kind === "issue" ? [intake.issueNumber] : []),
  ].join(" ");

export async function doesAnyWait(storageName: string, hasReplies: boolean): Promise<boolean> {
  const known = await indexedDB.databases();
  if (!known.some(({ name }) => name === storageName)) {
    return false;
  }
  const storage = await indexedDbStorage(storageName);
  try {
    const { events, drafts } = await storage.load();
    return (
      drafts.length > 0 ||
      (hasReplies && events.some(({ type }) => type === "sent")) ||
      waitingBatches(merge(emptyState, events)).length > 0
    );
  } finally {
    storage[Symbol.dispose]();
  }
}
