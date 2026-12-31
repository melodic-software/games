import type { BrowserContext, Cookie } from "playwright-core";

/** What belongs together: all cookies, or one kind of storage of one site. */
export type Scope = "cookies" | `local ${string}` | `databases ${string}`;
/** The smallest parts that two windows can change without disturbing each other, by name. */
export type Entries = ReadonlyMap<string, string>;

type State = Exclude<Parameters<BrowserContext["setStorageState"]>[0], string>;
export type OriginState = State["origins"][number] & {
  readonly indexedDB?: readonly Database[];
};

/** Playwright writes these, and leaves them out of its types. */
export interface Database {
  readonly name: string;
  readonly version: number;
  readonly stores: readonly Store[];
}
interface Store {
  readonly name: string;
  readonly keyPath?: string;
  readonly keyPathArray?: readonly string[];
  readonly records: readonly StoredRecord[];
}
interface StoredRecord {
  readonly key?: unknown;
  readonly keyEncoded?: unknown;
  readonly value?: unknown;
  readonly valueEncoded?: unknown;
}

type StoredCookie = Cookie & { readonly _crHasCrossSiteAncestor?: boolean };

const nameOfCookie = (cookie: StoredCookie): string =>
  JSON.stringify([
    cookie.domain,
    cookie.path,
    cookie.name,
    cookie.partitionKey ?? null,
    cookie._crHasCrossSiteAncestor ?? null,
  ]);

export const domainOfCookie = (nameOfEntry: string): string => JSON.parse(nameOfEntry)[0];

export const entriesOfCookies = (cookies: readonly Cookie[]): Map<string, string> =>
  new Map(cookies.map((cookie) => [nameOfCookie(cookie), JSON.stringify(cookie)]));

export const cookieOf = (value: string): Cookie => JSON.parse(value);

function memberOf(value: unknown, name: string): unknown {
  if (Array.isArray(value)) {
    const at = value.findIndex((word, index) => index % 2 === 1 && word === name);
    return at < 0 ? undefined : value[at + 1];
  }
  return (value as Record<string, unknown> | undefined)?.[name];
}

function keyOf({ keyPath, keyPathArray }: Store, record: StoredRecord): unknown {
  const own = record.key ?? record.keyEncoded;
  if (own !== undefined) {
    return own;
  }
  const value = record.value ?? record.valueEncoded;
  const paths = keyPathArray ?? [keyPath ?? ""];
  return paths.map((path) => path.split(".").filter(Boolean).reduce(memberOf, value) ?? null);
}

export function entriesOfDatabases(databases: readonly Database[]): Map<string, string> {
  const entries = new Map<string, string>();
  for (const { name, version, stores } of databases) {
    for (const store of stores) {
      const { records, ...shape } = store;
      entries.set(JSON.stringify([name, store.name]), JSON.stringify({ version, ...shape }));
      for (const record of records) {
        const key = keyOf(store, record);
        entries.set(JSON.stringify([name, store.name, key]), JSON.stringify(record));
      }
    }
  }
  return entries;
}

export function databasesOf(entries: Entries): Database[] {
  const databases = new Map<string, { version: number; stores: Map<string, Store> }>();
  const parts = [...entries].map(([name, value]) => ({
    path: JSON.parse(name) as [string, string, unknown?],
    value: JSON.parse(value),
  }));
  for (const { path, value } of parts.filter((part) => part.path.length === 2)) {
    const [name, store] = path;
    const { version, ...shape } = value;
    const database = databases.get(name) ?? { version, stores: new Map() };
    database.version = Math.max(database.version, version);
    database.stores.set(store, { ...shape, records: [] });
    databases.set(name, database);
  }
  for (const { path, value } of parts.filter((part) => part.path.length > 2)) {
    const [name, store] = path;
    (databases.get(name)?.stores.get(store)?.records as StoredRecord[] | undefined)?.push(value);
  }
  return [...databases].map(([name, { version, stores }]) => ({
    name,
    version,
    stores: [...stores.values()],
  }));
}

export const entriesOfLocalStorage = (
  items: readonly (readonly [string, string])[],
): Map<string, string> => new Map(items);

export const localStorageOf = (entries: Entries): OriginState["localStorage"] =>
  [...entries].map(([name, value]) => ({ name, value }));
