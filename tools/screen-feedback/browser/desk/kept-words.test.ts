import assert from "node:assert/strict";
import { test } from "node:test";

import { comment, id } from "../../core/fixtures/conversation.ts";
import type { Comment } from "../../core/generated/feedback-log.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";

function draftsOver(
  keep: DocumentSession["keep"],
  { sent = comment(1, "Wider"), kept = (): Comment | undefined => comment(1, "Narrower") } = {},
) {
  const dropped: string[] = [];
  const session: Partial<DocumentSession> = {
    keep,
    drop: async (one) => void dropped.push(one),
    setWriting: () => undefined,
  };
  const drafts = openDrafts({
    session: session as DocumentSession,
    kept,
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

test("words that cannot be kept hold up no others, and come back to their field", async () => {
  const kept: string[] = [];
  const { drafts } = draftsOver(async (item) => {
    if (item.id === id(2)) {
      throw new Error("The disk is full.");
    }
    kept.push(wordsOf(item));
  });
  drafts.begin({ item: comment(2, "Slow") });
  drafts.begin({ item: comment(3, "Blue") });
  assert.equal(drafts.trouble(), "", "the field with the other words has no trouble");
  await drafts.close();
  assert.ok(kept.includes("Blue"));
  assert.equal(drafts.now()?.item.id, id(2));
  assert.notEqual(drafts.trouble(), "");
});

test("words that another window deleted are kept again when the person leaves the field", async () => {
  const kept: string[] = [];
  const keep = async (item: Parameters<DocumentSession["keep"]>[0]): Promise<void> =>
    void kept.push(wordsOf(item));
  const { drafts } = draftsOver(keep, { kept: () => undefined });
  drafts.begin({ item: comment(2, "Slow") });
  await drafts.areKept();
  kept.length = 0;
  assert.equal(await drafts.close(), true);
  assert.deepEqual(kept, ["Slow"]);
});
