import { closeSync, createWriteStream, openSync, readdirSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";

import type { Storage } from "../core/contracts.ts";
import { folderOfFile, nameOfFiles, portableName } from "../core/copy-of-log.ts";
import { Refused } from "../core/refused.ts";

export class StoreInUse extends Error {}
export class UnknownVersion extends Error {}

const knownVersion = 2;

const onlyOwner = 0o600;
const databaseIsLocked = 5;
const diskIsFull = "ENOSPC";

const onlyOwnerFolder = 0o700;
const dayMilliseconds = 86_400_000;

function makeTables(database: DatabaseSync, path: string): void {
  const { user_version: version } = { ...database.prepare("PRAGMA user_version").get() };
  const isNew = database.prepare("SELECT 1 FROM sqlite_schema").get() === undefined;
  if (isNew && version === 0) {
    database.exec(`
      CREATE TABLE events (event TEXT NOT NULL) STRICT;
      CREATE TABLE drafts (id TEXT PRIMARY KEY, item TEXT NOT NULL) STRICT;
      CREATE TABLE comments (comment TEXT NOT NULL UNIQUE, page TEXT NOT NULL) STRICT;
      CREATE TABLE last_read (comment TEXT PRIMARY KEY, time TEXT NOT NULL) STRICT;
      PRAGMA user_version = ${knownVersion};
    `);
  } else if (version !== knownVersion) {
    throw new UnknownVersion(
      `"${path}" is a store of version ${version}. This tool knows version ${knownVersion}. Nothing in it was changed. Move the folder that it is in to another place, or use the tool that wrote it.`,
    );
  }
}

interface FolderStorage extends Storage, Disposable {
  pathOf(id: string): string | undefined;
}

export function folderStorage(path: string): FolderStorage {
  const files = join(dirname(path), nameOfFiles);
  const folderOf = (id: string): string => join(files, basename(folderOfFile(id)));
  function pathOf(id: string): string | undefined {
    try {
      const [name] = readdirSync(folderOf(id));
      return name === undefined ? undefined : join(folderOf(id), name);
    } catch {
      return undefined;
    }
  }
  closeSync(openSync(path, "a", onlyOwner));
  const database = new DatabaseSync(path, { timeout: 0 });
  try {
    database.exec(`
      PRAGMA locking_mode = EXCLUSIVE;
      PRAGMA synchronous = FULL;
      BEGIN EXCLUSIVE;
    `);
    makeTables(database, path);
    database.exec("COMMIT");
  } catch (error) {
    database.close();
    throw (error as { errcode?: number }).errcode === databaseIsLocked
      ? new StoreInUse("Another session has this store.")
      : error;
  }
  function asOne(write: () => void): void {
    database.exec("BEGIN");
    try {
      write();
      database.exec("COMMIT");
    } catch (error) {
      if (database.isTransaction) {
        database.exec("ROLLBACK");
      }
      throw error;
    }
  }
  const texts = (query: string): string[] =>
    database
      .prepare(query)
      .all()
      .map(({ text }) => String(text));
  const addEvent = database.prepare("INSERT INTO events VALUES (?)");
  const keepItem = database.prepare(
    "INSERT INTO drafts VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET item = excluded.item",
  );
  const dropItem = database.prepare("DELETE FROM drafts WHERE id = ?");
  const number = database.prepare("INSERT INTO comments VALUES (?, ?)");
  const keepTime = database.prepare(
    "INSERT INTO last_read VALUES (?, ?) ON CONFLICT (comment) DO UPDATE SET time = excluded.time",
  );
  return {
    load: async () => ({
      events: texts("SELECT event AS text FROM events ORDER BY rowid").map((one) =>
        JSON.parse(one),
      ),
      drafts: texts("SELECT item AS text FROM drafts ORDER BY rowid").map((one) => JSON.parse(one)),
      numberedComments: database
        .prepare("SELECT comment, page FROM comments ORDER BY rowid")
        .all()
        .map(({ comment, page }) => ({ comment: String(comment), page: String(page) })),
      lastRead: Object.fromEntries(
        database
          .prepare("SELECT comment, time FROM last_read")
          .all()
          .map(({ comment, time }) => [String(comment), String(time)]),
      ),
    }),
    async append(events) {
      asOne(() => {
        for (const event of events) {
          addEvent.run(JSON.stringify(event));
        }
      });
    },
    async clearLog() {
      asOne(() => database.exec("DELETE FROM events; DELETE FROM last_read"));
    },
    async keep(item) {
      keepItem.run(item.id, JSON.stringify(item));
    },
    async drop(id) {
      dropItem.run(id);
    },
    async giveNumber({ comment, page }) {
      number.run(comment, page);
    },
    async keepLastRead(comment, time) {
      keepTime.run(comment, time);
    },
    async keepFile({ id, name, content }) {
      const folder = folderOf(id);
      const incoming = `${folder}.incoming`;
      await rm(incoming, { recursive: true, force: true });
      await mkdir(incoming, { recursive: true, mode: onlyOwnerFolder });
      const to = createWriteStream(join(incoming, portableName(name)), {
        mode: onlyOwner,
        flush: true,
      });
      try {
        await pipeline(content, to);
      } catch (error) {
        await rm(incoming, { recursive: true, force: true });
        throw (error as { code?: string }).code === diskIsFull
          ? new Refused("file-unreadable", id)
          : error;
      }
      await rm(folder, { recursive: true, force: true });
      await rename(incoming, folder);
    },
    async readFile(id, mostBytes = Number.POSITIVE_INFINITY) {
      const at = pathOf(id);
      return at !== undefined && (await stat(at)).size <= mostBytes ? readFile(at) : undefined;
    },
    async keepOnlyFiles(named) {
      const known = new Set([...named].map((id) => basename(folderOf(id))));
      const there = await readdir(files).catch(() => []);
      for (const folder of there
        .filter((name) => !known.has(name))
        .map((name) => join(files, name))) {
        if ((await stat(folder)).mtimeMs < Date.now() - dayMilliseconds) {
          await rm(folder, { recursive: true, force: true });
        }
      }
    },
    pathOf,
    [Symbol.dispose]: () => database.close(),
  };
}
