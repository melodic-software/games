import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";

import { comment, id, numbered, sent } from "../core/fixtures/conversation.ts";
import { openWithOneTab } from "../core/fixtures/window.ts";
import { folderStorage, StoreInUse } from "./folder-storage.ts";

function pathFor(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "storage-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, "feedback.sqlite");
}

test("the next session goes on where the last one ended", async (t) => {
  const path = pathFor(t);
  const first = folderStorage(path);
  const { person, agent } = await openWithOneTab(first);
  for (const number of [1, 2, 3]) {
    await person.keep(comment(number, `Words ${number}`));
  }
  await person.send([id(1), id(2)]);
  await person.keep(comment(3, "Other words"));
  const before = { facts: (await agent.read()).facts, unsent: [comment(3, "Other words")] };
  first[Symbol.dispose]();

  using second = folderStorage(path);
  const { numberedComments, ...after } = await second.load();
  assert.deepEqual(after, before);
  assert.deepEqual(numberedComments, numbered(1, 2, 3));
  assert.equal(statSync(path).mode & 0o077, 0);
});

async function* piecesOf(...pieces: readonly string[]): AsyncGenerator<Uint8Array> {
  for (const piece of pieces) {
    if (piece === "the program ends") {
      throw new Error(piece);
    }
    yield Buffer.from(piece);
  }
}

test("a file is there as a whole or not at all, and only its owner reads it", async (t) => {
  using storage = folderStorage(pathFor(t));
  const name = "..\\a: plan?.txt";
  const kept = storage.keepFile({ id: id(1), name, content: piecesOf("One", "the program ends") });
  await assert.rejects(kept, /the program ends/);
  assert.equal(storage.pathOf(id(1)), undefined);

  await storage.keepFile({ id: id(1), name, content: piecesOf("One", "Two") });
  const path = storage.pathOf(id(1)) ?? "";
  assert.match(path, /\/files\/[^/]+\/_a_ plan_\.txt$/);
  assert.equal(readFileSync(path, "utf8"), "OneTwo");
  assert.equal(statSync(path).mode & 0o077, 0);
});

test("a file that belongs to nothing goes away, but not while a page may hold it", async (t) => {
  using storage = folderStorage(pathFor(t));
  for (const number of [1, 2, 3]) {
    await storage.keepFile({ id: id(number), name: "a.txt", content: piecesOf("One") });
  }
  const longAgo = new Date(Date.now() - 2 * 86_400_000);
  for (const number of [1, 2]) {
    utimesSync(dirname(storage.pathOf(id(number)) ?? ""), longAgo, longAgo);
  }
  await storage.keepOnlyFiles(new Set([id(1)]));
  const isThere = [1, 2, 3].map((number) => storage.pathOf(id(number)) !== undefined);
  assert.deepEqual(isThere, [true, false, true]);
});

test("two programs never write to one store", (t) => {
  const path = pathFor(t);
  using _first = folderStorage(path);
  assert.throws(() => folderStorage(path), StoreInUse);
});

test("a write that cannot be finished stores nothing", async (t) => {
  using storage = folderStorage(pathFor(t));
  const fact = sent(10, comment(1, "Wider"));
  const cannotBeWritten = { ...fact, toJSON: () => assert.fail() };
  await assert.rejects(storage.append([fact, cannotBeWritten]));
  assert.deepEqual((await storage.load()).facts, []);
  await storage.append([fact]);
  assert.deepEqual((await storage.load()).facts, [fact]);
});
