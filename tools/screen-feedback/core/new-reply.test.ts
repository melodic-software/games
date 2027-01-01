import assert from "node:assert/strict";
import { test } from "node:test";

import { acknowledged, at, comment, id, numbered, replied, sent } from "./fixtures/conversation.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";
import { hasNewReply, timeOfLastReply } from "./new-reply.ts";
import { type KnownComment, knownComments } from "./query.ts";

const begun = [sent(10, comment(1, "Wider")), acknowledged(10)];
const about = { comment: 1, batch: 10 };
function after(...events: readonly LogEvent[]): KnownComment {
  const state = merge(emptyState, [...begun, ...events]);
  const known = knownComments({ state, unsent: [], numberedComments: numbered(1) }).get(id(1));
  assert.ok(known);
  return known;
}

test("a reply is new until the person has seen it", () => {
  const known = after(replied(20, about, "question", "How wide?"));
  assert.equal(hasNewReply(known, {}), true);
  assert.equal(hasNewReply(known, { [id(1)]: at(19) }), true);
  assert.equal(hasNewReply(known, { [id(1)]: timeOfLastReply(known) }), false);
  assert.equal(hasNewReply(known, { [id(2)]: at(30) }), true, "another one was seen");
});

test("a reply that comes after the one that was seen is new again", () => {
  const first = after(replied(20, about, "question", "How wide?"));
  const seen = { [id(1)]: timeOfLastReply(first) };
  const second = after(
    replied(20, about, "question", "How wide?"),
    replied(21, about, "done", "Done"),
  );
  assert.equal(hasNewReply(second, seen), true);
});

test("nothing that was said, a step of the work and a receipt are no new reply", () => {
  assert.equal(hasNewReply(after(), {}), false);
  assert.equal(timeOfLastReply(after()), "");
  const working = after(replied(20, about, "in-progress", "Reading the styles"));
  assert.equal(hasNewReply(working, {}), false);
});
