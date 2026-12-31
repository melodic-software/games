import { randomUUID } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { domainOfCookie, type Scope } from "./entries.ts";
import { belongsTo, hostOf } from "./kept-sites.ts";

const ownerOnly = { folder: 0o700, file: 0o600 };
const patienceMilliseconds = 5000;
const primaryCode = 0xff;
const brokenCodes = { corrupt: 11, notDatabase: 26 };

export interface Kept {
  readonly value: string;
  /** Another one after every change, so a window notices what others did. */
  readonly stamp: string;
}
export interface Place {
  readonly scope: Scope;
  readonly name: string;
}
/** Without a value the entry is gone. The stamp is the one that this window saw last, and none if it never had the entry. */
export interface Change extends Place {
  readonly value?: string | undefined;
  readonly stamp?: string | undefined;
}
export type SignInFile = ReturnType<typeof open>;

export function signInFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const given = env["XDG_STATE_HOME"] ?? "";
  const state = isAbsolute(given) ? given : join(homedir(), ".local", "state");
  return join(state, "toolbox", "sign-ins.sqlite");
}

export const asideFrom = (path: string): string => `${path}.broken`;

const isBroken = (error: unknown): boolean =>
  Object.values(brokenCodes).includes(
    Number((error as { errcode?: number }).errcode) & primaryCode,
  );

/** What went wrong, without a word of what the file holds. */
export const codeOf = (error: unknown): string => {
  const { errcode, code } = error as { errcode?: number; code?: string };
  return errcode === undefined ? (code ?? "unknown reason") : `SQLite error ${errcode}`;
};

function repositoryAround(folder: string): string | undefined {
  if (existsSync(join(folder, ".git"))) {
    return folder;
  }
  return dirname(folder) === folder ? undefined : repositoryAround(dirname(folder));
}

/** A broken file is put aside, and a new one begins. */
export function openSignInFile(path: string, tell: (problem: string) => void): SignInFile {
  const folder = dirname(path);
  const repository = repositoryAround(folder);
  if (repository) {
    throw Object.assign(new Error(), { code: `${repository} is a repository` });
  }
  mkdirSync(folder, { recursive: true, mode: ownerOnly.folder });
  chmodSync(folder, ownerOnly.folder);
  closeSync(openSync(path, "a", ownerOnly.file));
  chmodSync(path, ownerOnly.file);
  const { ino } = statSync(path);
  try {
    return open(path);
  } catch (error) {
    if (!isBroken(error)) {
      throw error;
    }
    // Why: another window may have put the broken file aside already, and this would be the new one.
    if (statSync(path).ino === ino) {
      rmSync(`${path}-journal`, { force: true });
      renameSync(path, asideFrom(path));
    }
    tell(`The kept sign-ins were broken, so a new file begins. The old one is ${asideFrom(path)}.`);
    return openSignInFile(path, tell);
  }
}

function open(path: string) {
  const database = new DatabaseSync(path, { timeout: patienceMilliseconds });
  try {
    prepareTable(database);
  } catch (error) {
    database.close();
    throw error;
  }
  const readScope = database.prepare("SELECT name, value, stamp FROM entry WHERE scope = ?");
  const readEntry = database.prepare("SELECT value, stamp FROM entry WHERE scope = ? AND name = ?");
  const readPlaces = database.prepare("SELECT scope, name, stamp FROM entry");
  const remove = database.prepare("DELETE FROM entry WHERE scope = ? AND name = ?");
  const add = database.prepare("INSERT OR REPLACE INTO entry VALUES (?, ?, ?, ?)");
  const update = database.prepare(
    "UPDATE entry SET value = ?, stamp = ? WHERE scope = ? AND name = ? AND stamp = ?",
  );
  const readVersion = database.prepare("PRAGMA data_version");
  const versionNow = (): unknown => readVersion.get()?.["data_version"];
  let versionSeen = versionNow();

  function inOneStep(work: () => void): void {
    database.exec("BEGIN IMMEDIATE");
    try {
      work();
      database.exec("COMMIT");
    } catch (error) {
      if (database.isTransaction) {
        database.exec("ROLLBACK");
      }
      throw error;
    }
  }

  return {
    read: (scope: Scope): Map<string, Kept> =>
      new Map(
        readScope
          .all(scope)
          .map(({ name, value, stamp }) => [
            String(name),
            { value: String(value), stamp: String(stamp) },
          ]),
      ),
    readOne: ({ scope, name }: Place): Kept | undefined =>
      readEntry.get(scope, name) as unknown as Kept | undefined,
    places: (): (Place & Pick<Kept, "stamp">)[] =>
      readPlaces.all() as unknown as (Place & Pick<Kept, "stamp">)[],
    isChangedByOthers(): boolean {
      const before = versionSeen;
      versionSeen = versionNow();
      return versionSeen !== before;
    },
    // Why: a window with an older state must not bring back what another one removed.
    save(changes: readonly Change[]): string {
      const now = randomUUID();
      inOneStep(() => {
        for (const { scope, name, value, stamp } of changes) {
          if (value === undefined) {
            remove.run(scope, name);
          } else if (stamp === undefined) {
            add.run(scope, name, value, now);
          } else {
            update.run(value, now, scope, name, stamp);
          }
        }
      });
      return now;
    },
    forget(site?: string): void {
      const hostAt = ({ scope, name }: Place): string =>
        scope === "cookies" ? domainOfCookie(name) : hostOf(scope.slice(scope.indexOf(" ") + 1));
      inOneStep(() => {
        for (const place of readPlaces.all() as unknown as Place[]) {
          if (site === undefined || belongsTo(hostAt(place), site)) {
            remove.run(place.scope, place.name);
          }
        }
      });
    },
    close: (): void => database.close(),
  };
}

function prepareTable(database: DatabaseSync): void {
  database.exec(`
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS entry (
      scope TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, stamp TEXT NOT NULL,
      PRIMARY KEY (scope, name)
    ) STRICT;
  `);
  const answer = database.prepare("PRAGMA quick_check(1)").get()?.["quick_check"];
  if (answer !== "ok") {
    throw Object.assign(new Error(), { errcode: brokenCodes.corrupt });
  }
}
