import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { indexedDbStorage } from "../browser/storage/indexed-db.ts";
import type { Storage } from "../core/contracts.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { randomRuns } from "./conformance/random-runs.ts";
import { sessionSuite } from "./conformance/session.ts";
import { type Opens, storageSuite } from "./conformance/storage.ts";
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

sessionSuite("in memory", async () => memoryStorage());
sessionSuite("in a folder", newIn(inFolder));
sessionSuite("in the browser", newIn(inBrowser));

randomRuns("in memory", async () => memoryStorage(), 500);
randomRuns("in the browser", newIn(inBrowser), 50);

test("only the person can read the store", () => {
  const path = newPath();
  using _store = folderStorage(path);
  assert.equal(statSync(path).mode & 0o077, 0);
});

test("two programs never write to one store", () => {
  const path = newPath();
  using _first = folderStorage(path);
  assert.throws(() => folderStorage(path), StoreInUse);
});
