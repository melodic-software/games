import assert from "node:assert/strict";
import { test } from "node:test";

import type { Storage } from "../../core/contracts.ts";
import { comment, id, numbered } from "../../core/fixtures/conversation.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";

/** Opens the same place again and again. */
export type Opens = () => Promise<Storage & Disposable>;

const enough = 1000;
/** The content of a file that comes in pieces. One of them can be the end of the program. */
export async function* piecesOf(...pieces: readonly string[]): AsyncGenerator<Uint8Array> {
  for (const piece of pieces) {
    if (piece === "the program ends") {
      throw new Error(piece);
    }
    yield Buffer.from(piece);
  }
}

/** What a session may rely on that finds what an earlier one has stored. */
export function storageSuite(place: string, newPlace: () => Opens): void {
  test(`the next session ${place} goes on where the last one ended`, async () => {
    const open = newPlace();
    const first = await open();
    const { person, agent } = await openWithOneTab(first);
    for (const number of [1, 2, 3, 4]) {
      await person.keep(comment(number, `Words ${number}`));
    }
    await person.send([id(1), id(2)]);
    await person.keep(comment(3, "Other words"));
    const before = {
      facts: (await agent.read()).facts,
      unsent: [comment(3, "Other words"), comment(4, "Words 4")],
    };
    first[Symbol.dispose]();

    using second = await open();
    const { numberedComments, ...after } = await second.load();
    assert.deepEqual(after, before);
    assert.deepEqual(numberedComments, numbered(1, 2, 3, 4));
  });

  test(`a file ${place} is there as a whole or not at all, also for the next session`, async () => {
    const open = newPlace();
    const first = await open();
    const file = { id: id(1), name: "a.txt" };
    const kept = first.keepFile({ ...file, content: piecesOf("One", "the program ends") });
    await assert.rejects(kept, /the program ends/);
    assert.equal(await first.readFile(id(1), enough), undefined);
    await first.keepFile({ ...file, content: piecesOf("One", "Two") });
    first[Symbol.dispose]();

    using second = await open();
    const content = await second.readFile(id(1), enough);
    assert.equal(Buffer.from(content ?? []).toString(), "OneTwo");
    assert.equal(await second.readFile(id(1), 5), undefined, "it is larger than that");
  });
}

/** Files that nothing names, two days old and new ones. The place may measure time in its own way. */
export const oldFilesSuite = (
  place: string,
  open: Opens,
  makeOld: (storage: Storage, file: string) => Promise<void> | void,
): void =>
  void test(`a file ${place} that belongs to nothing goes away, but not while a page may hold it`, async () => {
    using storage = await open();
    for (const number of [1, 2, 3]) {
      await storage.keepFile({ id: id(number), name: "a.txt", content: piecesOf("One") });
    }
    await makeOld(storage, id(1));
    await makeOld(storage, id(2));
    await storage.keepOnlyFiles(new Set([id(1)]));
    const isThere = [1, 2, 3].map(
      async (number) => (await storage.readFile(id(number), enough)) !== undefined,
    );
    assert.deepEqual(await Promise.all(isThere), [true, false, true]);
  });
