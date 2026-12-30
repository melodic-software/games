import { closeSync, createWriteStream, openSync, readdirSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";

import type { Storage } from "../core/contracts.ts";

export class StoreInUse extends Error {}

const onlyOwner = 0o600;
const databaseIsLocked = 5;

const onlyOwnerFolder = 0o700;
const dayMilliseconds = 86_400_000;
const nameOfFiles = "files";
const mostLettersOfName = 80;

interface FolderStorage extends Storage, Disposable {
  pathOf(id: string): string | undefined;
}

// Why: Windows and Linux both open the folder, and an agent reads the kind of a file from the end of its name.
const nameOnDisk = (name: string): string =>
  name
    .replaceAll(/[\p{Cc}\\/:*?"<>|]/gu, "_")
    .slice(-mostLettersOfName)
    .replace(/^\.+/, "") || "file";

/** Keeps all words in one file, and the files that belong to them beside it. The program that opened it has it alone until it ends, however it ends. */
export function folderStorage(path: string): FolderStorage {
  const files = join(dirname(path), nameOfFiles);
  const folderOf = (id: string): string => join(files, basename(id.replace("urn:uuid:", "")));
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
      CREATE TABLE IF NOT EXISTS facts (fact TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS unsent (id TEXT PRIMARY KEY, item TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS comments (comment TEXT NOT NULL UNIQUE, page TEXT NOT NULL) STRICT;
      COMMIT;
    `);
  } catch (error) {
    database.close();
    throw (error as { errcode?: number }).errcode === databaseIsLocked
      ? new StoreInUse("Another session has this store.")
      : error;
  }
  const texts = (query: string): string[] =>
    database
      .prepare(query)
      .all()
      .map(({ text }) => String(text));
  const addFact = database.prepare("INSERT INTO facts VALUES (?)");
  const keepItem = database.prepare(
    "INSERT INTO unsent VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET item = excluded.item",
  );
  const dropItem = database.prepare("DELETE FROM unsent WHERE id = ?");
  const number = database.prepare("INSERT INTO comments VALUES (?, ?)");
  return {
    load: async () => ({
      facts: texts("SELECT fact AS text FROM facts ORDER BY rowid").map((one) => JSON.parse(one)),
      unsent: texts("SELECT item AS text FROM unsent ORDER BY rowid").map((one) => JSON.parse(one)),
      numberedComments: database
        .prepare("SELECT comment, page FROM comments ORDER BY rowid")
        .all()
        .map(({ comment, page }) => ({ comment: String(comment), page: String(page) })),
    }),
    async append(facts) {
      database.exec("BEGIN");
      try {
        for (const fact of facts) {
          addFact.run(JSON.stringify(fact));
        }
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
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
    // Why: a program that ends halfway must not leave a part that looks like the whole file.
    async keepFile({ id, name, content }) {
      const folder = folderOf(id);
      const incoming = `${folder}.incoming`;
      await rm(incoming, { recursive: true, force: true });
      await mkdir(incoming, { recursive: true, mode: onlyOwnerFolder });
      const to = createWriteStream(join(incoming, nameOnDisk(name)), {
        mode: onlyOwner,
        flush: true,
      });
      await pipeline(content, to);
      await rm(folder, { recursive: true, force: true });
      await rename(incoming, folder);
    },
    async readFile(id, mostBytes) {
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
