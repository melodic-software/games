import assert from "node:assert/strict";
import test from "node:test";

import {
  acknowledged,
  at,
  comment,
  id,
  numbered,
  replied,
  reply,
  sent,
} from "./fixtures/conversation.ts";
import { emptyState, merge } from "./log.ts";
import { isUnfinished, knownComments, waitingBatches } from "./query.ts";
import { textOf } from "./text.ts";

const state = merge(emptyState, [
  sent(10, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue"), comment(6, "Old")),
  acknowledged(10),
  replied(11, { comment: 1, batch: 10 }, "done"),
  replied(12, { comment: 2, batch: 10 }, "question"),
  replied(13, { comment: 6, batch: 10 }, "declined"),
  sent(20, comment(4, "Old words")),
  sent(30, comment(4, "New words", { modified: at(5) })),
  sent(40, reply(5, 3)),
]);

test("each thing waits once, in its newest version, in the batch that brought it", () => {
  assert.deepEqual(
    waitingBatches(state).map((batch) => [batch.id, batch.items.map((item) => item.id)]),
    [
      [id(30), [id(4)]],
      [id(40), [id(5)]],
    ],
  );
});

test("waiting batches come in the order they were sent, also when an older one arrives later", () => {
  const late = merge(emptyState, [
    sent(30, comment(3, "Third")),
    sent(20, comment(2, "Second")),
    sent(10, comment(1, "First")),
  ]);
  assert.deepEqual(
    waitingBatches(late).map((batch) => batch.id),
    [id(10), id(20), id(30)],
  );
});

test("a new agent learns what an earlier one left", () => {
  const known = knownComments({ state, unsent: [], numberedComments: numbered(1, 2, 3, 6, 4) });
  assert.deepEqual(
    [...known.values()].filter(isUnfinished).map(({ key }) => key),
    ["c2"],
  );
});

test("a new agent takes over what is read, in work or a question", () => {
  const left = merge(emptyState, [
    sent(10, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue"), comment(4, "Old")),
    acknowledged(10),
    replied(11, { comment: 2, batch: 10 }, "in-progress"),
    replied(12, { comment: 3, batch: 10 }, "question"),
    replied(13, { comment: 4, batch: 10 }, "done"),
  ]);
  const known = knownComments({ state: left, unsent: [], numberedComments: numbered(1, 2, 3, 4) });
  const unfinished = [...known.values()].filter(isUnfinished);
  assert.deepEqual(
    unfinished.map(({ status }) => status),
    ["read", "in-progress", "question"],
  );
});

test("everybody knows a comment by the same number, in its newest words", () => {
  const unsent = [comment(4, "Newest words", { modified: at(6) }), reply(8, 1), comment(9, "New")];
  const wasDropped = 7;
  const numberedComments = numbered(1, 2, wasDropped, 3, 6, 4, 9);
  const known = [...knownComments({ state, unsent, numberedComments }).values()];
  assert.deepEqual(
    known.map((one) => [one.number, textOf(one.comment), one.status]),
    [
      [1, "Wider", "unsent"],
      [2, "Slow", "question"],
      [4, "Blue", "sent"],
      [5, "Old", "declined"],
      [6, "Newest words", "unsent"],
      [7, "New", "unsent"],
    ],
  );
  assert.deepEqual(known[0]?.unsent, [reply(8, 1)]);
});
