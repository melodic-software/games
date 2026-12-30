import assert from "node:assert/strict";
import test from "node:test";

import { acknowledged, answered, at, comment, id, reply, sent } from "./fixtures/conversation.ts";
import type { Comment } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";
import { findThreads, unfinishedThreads, waitingBatches } from "./query.ts";

const elsewhere = "https://example.org/bays";
const target: Comment["target"] = [
  { type: "SpecificResource", id: id(31), source: `${elsewhere}/list`, scope: elsewhere },
];
const state = merge(emptyState, [
  sent(90, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue")),
  acknowledged(90),
  answered(50, 1, "done", "Made it Larger"),
  answered(51, 2, "question"),
  sent(91, comment(4, "Old words", { target })),
  sent(92, comment(4, "New words", { modified: at(5), target })),
  sent(93, reply(5, 3)),
]);
const idsOf = (threads: ReturnType<typeof findThreads>): string[] =>
  threads.map((thread) => thread.comment.id);

test("each thing waits once, in its newest version, in the batch that brought it", () => {
  assert.deepEqual(
    waitingBatches(state).map((batch) => [batch.id, batch.items.map((item) => item.id)]),
    [
      [id(92), [id(4)]],
      [id(93), [id(5)]],
    ],
  );
});

test("a new agent learns what an earlier one left", () => {
  assert.deepEqual(idsOf(unfinishedThreads(state)), [id(2)]);
});

test("comments are found by status, page and words together", () => {
  assert.deepEqual(idsOf(findThreads(state, { status: "sent" })), [id(3), id(4)]);
  assert.deepEqual(idsOf(findThreads(state, { status: "sent", page: elsewhere })), [id(4)]);
  assert.deepEqual(idsOf(findThreads(state, { words: "larger" })), [id(1)]);
});
