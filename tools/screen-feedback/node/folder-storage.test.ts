import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
