import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, mock, test } from "node:test";

import { openDB } from "idb";

import { indexedDbStorage } from "../browser/storage/indexed-db.ts";
import { withFallback } from "../browser/storage/with-fallback.ts";
import type { Storage } from "../core/contracts.ts";
import { contentOf } from "../core/edit.ts";
import { newAttachment, withAttachment } from "../core/files.ts";
import { at, comment, id, sent } from "../core/fixtures/conversation.ts";
import { openWithOneTab, type Person, windowIn } from "../core/fixtures/window.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { randomRuns } from "./conformance/random-runs.ts";
import { sessionSuite } from "./conformance/session.ts";
import { type Opens, oldFilesSuite, piecesOf, storageSuite } from "./conformance/storage.ts";
import { folderStorage, StoreInUse, UnknownVersion } from "./folder-storage.ts";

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

test("a file that the disk has no room for is refused, and takes up none", async () => {
  const path = newPath();
  using storage = folderStorage(path);
  async function* untilFull(): AsyncGenerator<Uint8Array> {
    yield Buffer.from("One");
    throw Object.assign(new Error("The disk is full."), { code: "ENOSPC" });
  }
  const kept = storage.keepFile({ id: id(1), name: "a.bin", content: untilFull() });
  await assert.rejects(kept, { reason: "file-unreadable" });
  assert.deepEqual(readdirSync(join(dirname(path), "files")), []);
});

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

const withFile = (number: number): Comment => {
  const file = newAttachment(id(number + 10), { name: "a.txt", type: "text/plain" });
  return withAttachment(comment(number, "See the file"), file);
};
test("a new start keeps the files of what is sent and of what is not, and no others", async () => {
  const storage = memoryStorage();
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

test("from whichever step on the storage fails, everything can still be sent", async () => {
  for (let steps = 0; ; steps += 1) {
    using database = await inBrowser()();
    let left = steps;
    let hasFailed = false;
    const failing = new Proxy(database, {
      get(target, name: keyof Storage) {
        const part = target[name];
        return typeof part !== "function" || name === "readFile"
          ? part
          : (...given: never[]): unknown => {
              left -= 1;
              return left < 0
                ? Promise.reject(new DOMException("Full", "QuotaExceededError"))
                : Reflect.apply(part, target, given);
            };
      },
    });
    const storage = withFallback(failing, () => {
      hasFailed = true;
    });
    const { person, agent } = await openWithOneTab(storage);
    const file = { id: id(11), name: "a.txt" };
    await person.keepFile({ ...file, content: piecesOf("One") });
    await person.keep(withFile(1));
    await person.keep(comment(2, "Slow"));
    await person.send([id(1), id(2)]);
    const sentNow = agent.waiting().flatMap(({ items }) => items.map((item) => item.id));
    assert.deepEqual(sentNow, [id(1), id(2)], `failed after ${steps} steps`);
    assert.equal(Buffer.from((await person.readFile(id(11))) ?? []).toString(), "One");
    if (!hasFailed) {
      return;
    }
  }
});

function failingAt(database: Storage, fails: (name: keyof Storage) => boolean): Storage {
  return new Proxy(database, {
    get(target, name: keyof Storage) {
      const part = target[name];
      return typeof part === "function" && fails(name)
        ? () => Promise.reject(new DOMException("Full", "QuotaExceededError"))
        : part;
    },
  });
}

test("a file that does not fit leaves the words in the store, and nothing is sent twice", async () => {
  const open = inBrowser();
  using database = await open();
  const told: string[] = [];
  const storage = withFallback(
    failingAt(database, (name) => name === "keepFile"),
    (what) => told.push(what),
  );
  const { person } = await openWithOneTab(storage);
  await person.keepFile({ id: id(11), name: "a.txt", content: piecesOf("One") });
  await person.keep(withFile(1));
  await person.send([id(1)]);
  assert.equal(Buffer.from((await person.readFile(id(11))) ?? []).toString(), "One");
  using again = await open();
  const { events, drafts } = await again.load();
  assert.deepEqual([events.length, drafts, told], [1, [], ["file"]]);
});

test("a comment stays in a store that fails until it has arrived, and not longer", async () => {
  const open = inBrowser();
  using database = await open();
  let isFull = false;
  const storage = withFallback(
    failingAt(database, (name) => isFull && name !== "drop"),
    () => undefined,
  );
  const { person, agent } = await openWithOneTab(storage);
  await person.keep(comment(1, "Too small"));
  isFull = true;
  await person.send([id(1)]);
  using again = await open();
  const draftsThere = async (): Promise<string[]> =>
    (await again.load()).drafts.map((item) => item.id);
  assert.deepEqual(await draftsThere(), [id(1)], "it has not arrived yet");
  const [batch = assert.fail("Nothing was sent.")] = agent.waiting();
  await agent.acknowledge(batch.id);
  assert.deepEqual(await draftsThere(), []);
});

test("over plain HTTP, where a browser has no locks, two windows lose and repeat nothing", async () => {
  const usual = Object.getOwnPropertyDescriptor(navigator, "locks");
  Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  const open = inBrowser();
  using mine = await open();
  using other = await open();
  if (usual) {
    Object.defineProperty(navigator, "locks", usual);
  } else {
    Reflect.deleteProperty(navigator, "locks");
  }
  const { person } = await openWithOneTab(mine);
  await person.keep(comment(1, "Too"));
  const { openTab, agent } = await openWithOneTab(other);
  await person.keep(comment(1, "Too small"));
  const there = openTab();
  const older = { item: comment(1, "To"), basedOn: contentOf(comment(1, "Too")) };
  await assert.rejects(there.keep(older), { reason: "changed-elsewhere" });
  await person.send([id(1)]);
  await there.send([id(1)]);
  assert.equal((await agent.read()).events.length, 1);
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
  await person.markRead(id(1), at(5));
  await agent.read();
  assert.equal(shown().events.length, 2);
  assert.deepEqual(shown().lastRead, { [id(1)]: at(5) });
  await person.clear();
  await person.keep(comment(3, "Slow"));
  await person.send([id(3)]);
  const { events } = await agent.read();
  assert.deepEqual(events, shown().events);
  assert.deepEqual(shown().lastRead, {});
  assert.equal(agent.waiting().length, 1);
});

for (const [end, how] of [
  ["deleted", (person: Person) => person.drop(id(1))],
  ["sent", (person: Person) => person.send([id(1)])],
] as const) {
  test(`a window lets go of a draft that another one has ${end}`, async () => {
    const open = inBrowser();
    using mine = await open();
    using other = await open();
    const { person } = await openWithOneTab(mine);
    const { person: there, agent } = await openWithOneTab(other);
    const told: string[] = [];
    there.open(
      (push) => push.type === "dropped" && told.push(push.id),
      new AbortController().signal,
    );
    const shown = windowIn(there);
    await person.keep(comment(1, "Wider"));
    await person.keep(comment(2, "Slow"));
    await agent.read();
    assert.deepEqual(
      shown().drafts.map((one) => one.id),
      [id(1), id(2)],
    );
    await how(person);
    await agent.read();
    assert.deepEqual(
      shown().drafts.map((one) => one.id),
      [id(2)],
    );
    assert.deepEqual(told, [id(1)]);
  });
}

test("a write that cannot be finished stores nothing", async () => {
  using storage = folderStorage(newPath());
  const event = sent(10, comment(1, "Wider"));
  const cannotBeWritten = { ...event, toJSON: () => assert.fail() };
  await assert.rejects(storage.append([event, cannotBeWritten]));
  assert.deepEqual((await storage.load()).events, []);
  await storage.append([event]);
  assert.deepEqual((await storage.load()).events, [event]);
});

test("a store that ends a write by itself says why, and goes on afterwards", async () => {
  const path = newPath();
  folderStorage(path)[Symbol.dispose]();
  const database = new DatabaseSync(path);
  const fails = (action: string): string => `
    CREATE TRIGGER ${action.split(" ")[0]}_fails BEFORE ${action}
    BEGIN SELECT RAISE(ROLLBACK, 'The disk is full'); END;`;
  database.exec(fails("INSERT ON events WHEN new.event LIKE '%Wider%'"));
  database.exec(fails("DELETE ON events"));
  database.close();
  using storage = folderStorage(path);
  const event = sent(10, comment(1, "Smaller"));
  await storage.append([event]);
  await assert.rejects(storage.append([sent(11, comment(2, "Wider"))]), /The disk is full/);
  await assert.rejects(storage.clearLog(), /The disk is full/);
  await storage.append([event]);
  assert.deepEqual((await storage.load()).events, [event, event]);
});

test("two programs never write to one store", () => {
  const path = newPath();
  using _first = folderStorage(path);
  assert.throws(() => folderStorage(path), StoreInUse);
});

test("a store of a version that this tool does not know is refused by name, and stays as it is", () => {
  for (const [version, table] of [
    [0, "CREATE TABLE facts (fact TEXT NOT NULL) STRICT"],
    [1, "CREATE TABLE events (event TEXT NOT NULL) STRICT"],
    [3, "CREATE TABLE events (event TEXT NOT NULL, page TEXT) STRICT"],
  ] as const) {
    const path = newPath();
    const database = new DatabaseSync(path);
    database.exec(`${table}; PRAGMA user_version = ${version}`);
    database.close();
    const written = readFileSync(path);
    assert.throws(
      () => folderStorage(path),
      (error: Error) =>
        error instanceof UnknownVersion &&
        error.message.includes(`a store of version ${version}. This tool knows version 2.`),
    );
    assert.deepEqual(readFileSync(path), written);
  }
});

test("a database in the browser that a newer tool wrote is refused, and stays as it is", async () => {
  const name = "database of a newer tool";
  const newer = await openDB(name, 2, {
    upgrade: (created) => void created.createObjectStore("events"),
  });
  newer.close();
  await assert.rejects(indexedDbStorage(name), { name: "VersionError" });
  const known = await indexedDB.databases();
  assert.equal(known.find((one) => one.name === name)?.version, 2);
});
