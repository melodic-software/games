import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { keepDrafts } from "./drafts.ts";

class Shelf {
  isFull = false;
  readonly [name: string]: unknown;
  getItem(name: string): string | null {
    return (this[name] as string | undefined) ?? null;
  }
  setItem(name: string, words: string): void {
    if (this.isFull) {
      throw new Error("QuotaExceededError");
    }
    Object.assign(this, { [name]: words });
  }
  removeItem(name: string): void {
    Reflect.deleteProperty(this, name);
  }
}
let shelf = new Shelf();
beforeEach(() => {
  shelf = new Shelf();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => shelf });
});

test("Words that were begun were gone after a reload.", () => {
  const long = "Two lines,\nand many words. ".repeat(2000);
  assert.ok(long.length > 20_000);
  keepDrafts("choice ").putDraft("why", long);
  const again = keepDrafts("choice ");
  assert.equal(again.draftOf("why"), long, "every letter and every line");
  assert.deepEqual(again.draftKeys(), ["why"]);
  assert.deepEqual(keepDrafts("other ").draftKeys(), [], "another page has its own");
});

test("what was written while the words were sent stays", () => {
  const drafts = keepDrafts("choice ");
  drafts.putDraft("why", "First");
  drafts.putDraft("why", "First, and more");
  drafts.dropDraft("why", "First");
  assert.equal(drafts.draftOf("why"), "First, and more");
  drafts.dropDraft("why", "First, and more");
  assert.equal(drafts.draftOf("why"), "");
  assert.deepEqual(drafts.draftKeys(), []);
});

test("Nobody was told that the browser kept no words.", () => {
  const heard: string[] = [];
  const drafts = keepDrafts("choice ", (trouble) => heard.push(trouble));
  shelf.isFull = true;
  drafts.putDraft("why", "Lost?");
  drafts.putDraft("why", "Lost? No.");
  assert.equal(heard.length, 1, "it is said once, not with every letter");
  assert.match(heard[0] ?? "", /cannot keep your words/);
  assert.equal(drafts.draftOf("why"), "Lost? No.", "the page itself still has them");
  assert.deepEqual(drafts.draftKeys(), ["why"]);
  shelf.isFull = false;
  drafts.putDraft("why", "Kept.");
  assert.equal(heard[1], "", "and it is taken back");
  assert.equal(keepDrafts("choice ").draftOf("why"), "Kept.");
});

test("a page hears when words are begun or gone, also in another window", () => {
  const otherWindows = new EventTarget();
  Object.assign(globalThis, {
    addEventListener: otherWindows.addEventListener.bind(otherWindows),
  });
  const drafts = keepDrafts("choice ");
  let heard = 0;
  drafts.watchDrafts(() => {
    heard += 1;
  });
  drafts.putDraft("why", "F");
  drafts.putDraft("why", "First");
  assert.equal(heard, 1, "not with every letter");
  drafts.dropDraft("why", "First");
  assert.equal(heard, 2);
  for (const key of ["choice why", "other why"]) {
    otherWindows.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: "There" }));
  }
  assert.equal(heard, 3, "and nothing about the words of another page");
  let alsoHeard = 0;
  drafts.watchDrafts(() => {
    alsoHeard += 1;
  });
  drafts.putDraft("why", "Again");
  drafts.dropDraft("why", "Again");
  assert.deepEqual([heard, alsoHeard], [5, 2], "a second one hears it, and so does the first");
  Reflect.deleteProperty(globalThis, "addEventListener");
});
