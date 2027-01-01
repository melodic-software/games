import assert from "node:assert/strict";
import { test } from "node:test";

import { allFilesOf, type KindOfFiles } from "./all-files.ts";
import { newAttachment, withAttachment } from "./files.ts";
import { at, comment, id, numbered, reply, sent } from "./fixtures/conversation.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";
import { knownComments } from "./query.ts";

const withFile = <One extends Comment | Reply>(item: One, name: string, type: string): One =>
  withAttachment(item, newAttachment(id(500 + name.length), { name, type }));

test("all files of all comments and replies stand together, the newest first", () => {
  const known = knownComments({
    state: merge(emptyState, [
      sent(1, withFile(comment(1, "Like this"), "sketch.png", "image/png")),
      sent(2, comment(2, "Without a file")),
    ]),
    drafts: [
      withFile(reply(20, 1, { created: at(5) }), "list.txt", "text/plain"),
      withFile(comment(3, "New", { created: at(3) }), "a.csv", "text/csv"),
    ],
    numberedComments: numbered(1, 2, 3),
  });
  const names = (kind?: KindOfFiles): unknown[] =>
    allFilesOf(known.values(), kind).map((one) => [one.known.number, one.attachment.label]);
  assert.deepEqual(names(), [
    [1, "list.txt"],
    [3, "a.csv"],
    [1, "sketch.png"],
  ]);
  assert.deepEqual(names("pictures"), [[1, "sketch.png"]]);
  assert.deepEqual(names("others"), [
    [1, "list.txt"],
    [3, "a.csv"],
  ]);
});
