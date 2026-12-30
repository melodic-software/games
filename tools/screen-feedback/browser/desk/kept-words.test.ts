import assert from "node:assert/strict";
import { test } from "node:test";

import { comment, id } from "../../core/fixtures/conversation.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";

function draftsOver(keep: DocumentSession["keep"], sent = comment(1, "Wider")) {
  const dropped: string[] = [];
  const session: Partial<DocumentSession> = {
    keep,
    drop: async (one) => void dropped.push(one),
    setWriting: () => undefined,
  };
  const drafts = openDrafts({
    session: session as DocumentSession,
    kept: () => comment(1, "Narrower"),
    sent: ({ id: one }) => (one === sent.id ? sent : undefined),
    isLost: () => false,
    explain: String,
    changed: () => undefined,
  });
  return { drafts, dropped };
}

test("a page may be loaded again when all words are kept, and not before", async () => {
  const onTheWay = Promise.withResolvers<void>();
  const { drafts } = draftsOver(() => onTheWay.promise);
  drafts.begin({ item: comment(2, "Slow") });
  let areKept: boolean | undefined;
  const asked = drafts.areKept().then((answer) => {
    areKept = answer;
  });
  await new Promise(setImmediate);
  assert.equal(areKept, undefined);
  onTheWay.resolve();
  await asked;
  assert.equal(areKept, true);

  const { drafts: failing } = draftsOver(() => Promise.reject(new Error("The disk is full.")));
  failing.begin({ item: comment(2, "Slow") });
  assert.equal(await failing.areKept(), false);
});

test("words that are again as they were sent are no change", async () => {
  const kept: string[] = [];
  const { drafts, dropped } = draftsOver(async (item) => void kept.push(wordsOf(item)));
  drafts.begin({ item: comment(1, "Wider") });
  assert.deepEqual(kept, []);
  drafts.write("Narrower");
  drafts.write("Wider");
  await drafts.close();
  assert.deepEqual(dropped, [id(1)]);
});
