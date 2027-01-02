import assert from "node:assert/strict";
import { test } from "node:test";

import { acknowledged, at, comment, id, numbered, replied, sent } from "./fixtures/conversation.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";
import { type KnownComment, knownComments } from "./query.ts";
import { hasUnreadReply, timeOfLastReply } from "./unread-reply.ts";

const begun = [sent(10, comment(1, "Wider")), acknowledged(10)];
const about = { comment: 1, batch: 10 };
function after(...events: readonly LogEvent[]): KnownComment {
  const state = merge(emptyState, [...begun, ...events]);
  const known = knownComments({ state, drafts: [], numberedComments: numbered(1) }).get(id(1));
  assert.ok(known);
  return known;
}

test("a reply is unread until the person has read it", () => {
  const known = after(replied(20, about, "question", "How wide?"));
  assert.equal(hasUnreadReply(known, {}), true);
  assert.equal(hasUnreadReply(known, { [id(1)]: at(19) }), true);
  assert.equal(hasUnreadReply(known, { [id(1)]: timeOfLastReply(known) }), false);
  assert.equal(hasUnreadReply(known, { [id(2)]: at(30) }), true, "another one was read");
});

test("a reply that comes after the one that was read is unread again", () => {
  const first = after(replied(20, about, "question", "How wide?"));
  const lastRead = { [id(1)]: timeOfLastReply(first) };
  const second = after(
    replied(20, about, "question", "How wide?"),
    replied(21, about, "done", "Done"),
  );
  assert.equal(hasUnreadReply(second, lastRead), true);
});

test("nothing that was said, a step of the work and a receipt are no new reply", () => {
  assert.equal(hasUnreadReply(after(), {}), false);
  assert.equal(timeOfLastReply(after()), "");
  const working = after(replied(20, about, "in-progress", "Reading the styles"));
  assert.equal(hasUnreadReply(working, {}), false);
});
