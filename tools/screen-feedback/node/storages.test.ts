import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, mock, test } from "node:test";

import { indexedDbStorage } from "../browser/storage/indexed-db.ts";
import type { Storage } from "../core/contracts.ts";
import { newAttachment, withAttachment } from "../core/files.ts";
import { comment, id, sent } from "../core/fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "../core/fixtures/window.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { randomRuns } from "./conformance/random-runs.ts";
import { sessionSuite } from "./conformance/session.ts";
import { type Opens, oldFilesSuite, piecesOf, storageSuite } from "./conformance/storage.ts";
import { folderStorage, StoreInUse } from "./folder-storage.ts";

const cleanUp = new AsyncDisposableStack();
after(() => cleanUp.disposeAsync());

function newPath(): string {
  const folder = mkdtempSync(join(tmpdir(), "storage-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, "feedback.sqlite");
}
function inFolder(): Opens {
  const path = newPath();
  return async () => folderStorage(path);
}
let databases = 0;
function inBrowser(): Opens {
  databases += 1;
  const name = `database ${databases}`;
  return () => indexedDbStorage(name);
}
const newIn = (newPlace: () => Opens) => async (): Promise<Storage> =>
  cleanUp.use(await newPlace()());

storageSuite("in a folder", inFolder);
storageSuite("in the browser", inBrowser);

const longAgo = Date.now() - 2 * 86_400_000;
const pathOfOld = newPath();
oldFilesSuite(
  "in a folder",
  async () => folderStorage(pathOfOld),
  (_storage, file) => {
    const folder = join(dirname(pathOfOld), "files", file.replace("urn:uuid:", ""));
    utimesSync(folder, new Date(longAgo), new Date(longAgo));
  },
);
oldFilesSuite("in the browser", inBrowser(), async (storage, file) => {
  mock.timers.enable({ apis: ["Date"], now: longAgo });
  await storage.keepFile({ id: file, name: "a.txt", content: piecesOf("One") });
  mock.timers.reset();
});

sessionSuite("in memory", async () => memoryStorage());
sessionSuite("in a folder", newIn(inFolder));
sessionSuite("in the browser", newIn(inBrowser));

randomRuns("in memory", async () => memoryStorage(), 500);
randomRuns("in the browser", newIn(inBrowser), 50);

test("only the person can read a file, and its name is good on every computer", async () => {
  using storage = folderStorage(newPath());
  await storage.keepFile({ id: id(1), name: "..\\a: plan?.txt", content: piecesOf("One") });
  const path = storage.pathOf(id(1)) ?? "";
  assert.match(path, /\/files\/[^/]+\/_a_ plan_\.txt$/);
  assert.equal(readFileSync(path, "utf8"), "One");
  assert.equal(statSync(path).mode & 0o077, 0);
});

test("only the person can read the store", () => {
  const path = newPath();
  using _store = folderStorage(path);
  assert.equal(statSync(path).mode & 0o077, 0);
});

test("a new start keeps the files of what is sent and of what is not, and no others", async () => {
  const storage = memoryStorage();
  const withFile = (number: number): Comment => {
    const file = newAttachment(id(number + 10), { name: "a.txt", type: "text/plain" });
    return withAttachment(comment(number, "See the file"), file);
  };
  const { person } = await openWithOneTab(storage);
  for (const file of [11, 12, 13].map(id)) {
    await person.keepFile({ id: file, name: "a.txt", content: piecesOf("a") });
  }
  await person.keep(withFile(1));
  await person.send([id(1)]);
  await person.keep(withFile(2));
  const { person: again } = await openWithOneTab(storage);
  const found = await Promise.all([11, 12, 13].map((file) => again.readFile(id(file))));
  assert.deepEqual(found.map(Boolean), [true, true, false]);
});

test("a window learns that another one has cleared the history", async () => {
  const open = inBrowser();
  using mine = await open();
  using other = await open();
  const { person } = await openWithOneTab(mine);
  const { person: there, agent } = await openWithOneTab(other);
  const shown = windowIn(there);
  for (const number of [1, 2]) {
    await person.keep(comment(number, "Wider"));
    await person.send([id(number)]);
  }
  await agent.read();
  assert.equal(shown().facts.length, 2);
  await person.clear();
  await person.keep(comment(3, "Slow"));
  await person.send([id(3)]);
  const { facts } = await agent.read();
  assert.deepEqual(facts, shown().facts);
  assert.equal(agent.waiting().length, 1);
});

test("a write that cannot be finished stores nothing", async () => {
  using storage = folderStorage(newPath());
  const fact = sent(10, comment(1, "Wider"));
  const cannotBeWritten = { ...fact, toJSON: () => assert.fail() };
  await assert.rejects(storage.append([fact, cannotBeWritten]));
  assert.deepEqual((await storage.load()).facts, []);
  await storage.append([fact]);
  assert.deepEqual((await storage.load()).facts, [fact]);
});

test("two programs never write to one store", () => {
  const path = newPath();
  using _first = folderStorage(path);
  assert.throws(() => folderStorage(path), StoreInUse);
});
