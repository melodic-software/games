import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { comment, id } from "../../core/fixtures/conversation.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";

test("words are safe while a file is still on its way", async () => {
  const kept: string[] = [];
  const session: Pick<DocumentSession, "keep" | "keepFile" | "setWriting"> = {
    keep: async (item) => void kept.push(wordsOf(item)),
    keepFile: () => new Promise(() => undefined),
    setWriting: () => undefined,
  };
  const drafts = openDrafts({
    session: session as DocumentSession,
    pictures: {
      begin: () => ({ moment: undefined as never, files: new Map() }),
      take: () => Promise.reject(new Error("Nobody asks for one.")),
    },
    kept: () => undefined,
    isLost: () => false,
    explain: String,
    changed: () => undefined,
  });
  drafts.begin({ item: comment(1, "One"), isOneClick: false });
  drafts.attach(id(2), new File(["a"], "a.txt"));
  await setImmediate();
  await setImmediate();
  drafts.write("One and two");
  await setImmediate();
  await setImmediate();
  assert.equal(kept.at(-1), "One and two");
});
