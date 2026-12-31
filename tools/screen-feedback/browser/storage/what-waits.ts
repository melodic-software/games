import { emptyState, merge } from "../../core/log.ts";
import { waitingBatches } from "../../core/query.ts";
import type { Intake } from "../deliveries/intake.ts";
import { indexedDbStorage } from "./indexed-db.ts";

export const placeOf = ({ repository, target }: Intake): string =>
  `screen-feedback ${repository} ${target ?? ""}`.trim();

export async function doesAnyWait(place: string): Promise<boolean> {
  const known = await indexedDB.databases();
  if (!known.some(({ name }) => name === place)) {
    return false;
  }
  const storage = await indexedDbStorage(place);
  try {
    const { facts, unsent } = await storage.load();
    return unsent.length > 0 || waitingBatches(merge(emptyState, facts)).length > 0;
  } finally {
    storage[Symbol.dispose]();
  }
}
