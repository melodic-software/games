import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { comment } from "../../core/fixtures/conversation.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";

test("words that are deleted while they are saved do not come back", async () => {
  const stored = new Map<string, Comment | Reply>();
  const firstSave = Promise.withResolvers<void>();
  const drafts = openDrafts({
    session: {
      setWriting: () => undefined,
      async keep(item) {
        await firstSave.promise;
        stored.set(item.id, item);
      },
    } as Partial<DocumentSession> as DocumentSession,
    kept: (id) => stored.get(id),
    isLost: () => false,
    explain: String,
    changed: () => undefined,
  });
  const said = comment(1, "One");
  drafts.begin({ item: said, isOneClick: false });
  drafts.write("");
  firstSave.resolve();
  await setImmediate();
  assert.equal(wordsOf(stored.get(said.id) ?? said), "");
});
