import { closeSync, openSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import type { Storage } from "../core/contracts.ts";

export class StoreInUse extends Error {}

const onlyOwner = 0o600;
const databaseIsLocked = 5;

/** Keeps everything in one file. The program that opened it has it alone until it ends, however it ends. */
export function folderStorage(path: string): Storage & Disposable {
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
    async clearLog() {
      database.exec("DELETE FROM facts");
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
    [Symbol.dispose]: () => database.close(),
  };
}
