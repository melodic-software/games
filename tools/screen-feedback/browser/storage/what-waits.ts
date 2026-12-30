import { emptyState, merge } from "../../core/log.ts";
import { waitingBatches } from "../../core/query.ts";
import type { Intake } from "../deliveries/intake.ts";
import { indexedDbStorage } from "./indexed-db.ts";

/** The name under which this browser keeps what is said about one target. */
export const placeOf = ({ repository, target }: Intake): string =>
  `screen-feedback ${repository} ${target ?? ""}`.trim();

/** Whether this browser still has something that did not go out. It leaves nothing behind where nobody has written. */
export async function doesAnyWait(place: string): Promise<boolean> {
  const known = await indexedDB.databases();
  if (!known.some(({ name }) => name === place)) {
    return false;
  }
  // Why: "using" ends in an error where the browser is older than it.
  const storage = await indexedDbStorage(place);
  try {
    const { facts, unsent } = await storage.load();
    return unsent.length > 0 || waitingBatches(merge(emptyState, facts)).length > 0;
  } finally {
    storage[Symbol.dispose]();
  }
}
