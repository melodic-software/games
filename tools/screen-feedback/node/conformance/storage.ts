import assert from "node:assert/strict";
import { test } from "node:test";

import type { Storage } from "../../core/contracts.ts";
import { comment, id, numbered } from "../../core/fixtures/conversation.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";

/** Opens the same place again and again. */
export type Opens = () => Promise<Storage & Disposable>;

/** What a session may rely on that finds what an earlier one has stored. */
export const storageSuite = (place: string, newPlace: () => Opens): void =>
  void test(`the next session ${place} goes on where the last one ended`, async () => {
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
