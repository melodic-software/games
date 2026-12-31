import type { Cookie } from "playwright-core";

import type { Snapshot, StorageOfSite } from "./snapshots.ts";

export const nothing: Snapshot = { cookies: [], origins: [] };

export const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

export const idOf = ({ name, domain, path, partitionKey }: Partial<Cookie>): string =>
  JSON.stringify([name, domain, path, partitionKey]);

function change<Item extends { readonly name: string }>(
  kept: readonly Item[],
  before: readonly Item[],
  now: readonly Item[],
): Item[] {
  const was = new Map(before.map((item) => [idOf(item), item]));
  const is = new Map(now.map((item) => [idOf(item), item]));
  const items = new Map(kept.map((item) => [idOf(item), item]));
  for (const id of was.keys()) {
    if (!is.has(id)) {
      items.delete(id);
    }
  }
  for (const [id, item] of is) {
    if (!isSame(item, was.get(id))) {
      items.set(id, item);
    }
  }
  return [...items.values()];
}

/** The kept snapshot with what changed in one window, so that the sign-in of another one stays. */
export function withChanges(kept: Snapshot, before: Snapshot, now: Snapshot): Snapshot {
  const [keptSite, siteBefore, siteNow] = [kept, before, now].map(
    ({ origins }) => origins[0] as StorageOfSite | undefined,
  );
  const cookies = change(kept.cookies, before.cookies, now.cookies);
  if (!siteNow) {
    return { cookies, origins: kept.origins };
  }
  const areDatabasesSame = isSame(siteNow.indexedDB, siteBefore?.indexedDB ?? []);
  const storage: StorageOfSite = {
    origin: siteNow.origin,
    localStorage: change(
      keptSite?.localStorage ?? [],
      siteBefore?.localStorage ?? [],
      siteNow.localStorage,
    ),
    indexedDB: areDatabasesSame ? (keptSite?.indexedDB ?? []) : siteNow.indexedDB,
  };
  return { cookies, origins: [storage] };
}
