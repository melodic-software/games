import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { type AgentNow, agentNow } from "./agent-now.ts";
import type { Presence } from "./contracts.ts";
import {
  acknowledged,
  answered,
  at,
  comment,
  explained,
  id,
  page,
  reply,
  sent,
  withdrawn,
} from "./fixtures/conversation.ts";
import type { Fact } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";

const nobody: Presence = { isListening: false, lastHeard: at(0) };
const now = (minute: number, facts: readonly Fact[], presence: Presence = nobody): AgentNow =>
  agentNow({ presence, facts, state: merge(emptyState, facts) }, Date.parse(at(minute)));
const listening = (minute: number): Presence => ({ isListening: true, lastHeard: at(minute) });
const step = { words: "Running all tests", at: at(14) };

const first = sent(10, comment(1, "Wider"), comment(2, "Slow"));
const begun = [first, acknowledged(10), answered(12, { comment: 1, batch: 10 }, "working")];
const finished = [
  ...begun,
  answered(13, { comment: 1, batch: 10 }, "done"),
  answered(14, { comment: 2, batch: 10 }, "declined"),
];

test("before anything was sent, only the connection counts", () => {
  assert.deepEqual(now(3, []), { is: "away", lastActive: at(0) });
  assert.deepEqual(now(3, [], listening(0)), { is: "listens" });
});

test("what nobody has read says since when, and when an agent was last active", () => {
  assert.deepEqual(now(11, [first], { isListening: false, lastHeard: at(9) }), {
    is: "unread",
    since: at(10),
    lastActive: at(9),
  });
  assert.equal(now(41, [...finished, sent(40, reply(3, 1))]).is, "unread");
});

test("an agent works on what it said last, and only what it said counts as work", () => {
  assert.deepEqual(now(11, [first, acknowledged(10)]), { is: "read", since: at(10) });
  const works = now(13, begun);
  assert.deepEqual([works.is, "step" in works && works.step?.comment], ["works", id(1)]);
  assert.deepEqual(now(15, begun, { isListening: false, lastHeard: at(14), step }), {
    is: "works",
    since: at(14),
    step: { words: step.words },
  });
  assert.equal(now(13, begun, listening(12)).is, "works", "it can listen beside its work");
  assert.equal(now(13, [...begun, sent(13, comment(4, "Blue"))]).is, "works");
});

test("work without a sign for five minutes is no longer claimed", () => {
  assert.equal(now(16, begun).is, "works");
  const silent = now(17, begun);
  assert.deepEqual([silent.is, "since" in silent && silent.since], ["silent", at(12)]);
  assert.equal(now(20, begun, { isListening: false, lastHeard: at(19) }).is, "silent");
  assert.deepEqual(now(20, begun, listening(19)), { is: "listens" }, "to listen is not to work");
});

test("who explains something is not silent", () => {
  const read = [first, acknowledged(10)];
  assert.equal(now(16, read).is, "silent");
  assert.equal(now(16, [...read, explained(14, page, "Small")]).is, "read");
});

test("without anything to do, all that is known is when an agent was last active", () => {
  assert.deepEqual(now(59, finished, { isListening: false, lastHeard: at(14) }), {
    is: "away",
    lastActive: at(14),
  });
  assert.equal(now(15, finished, { isListening: false, lastHeard: at(14), step }).is, "works");
  const asked = [first, acknowledged(10), answered(11, { comment: 1, batch: 10 }, "question")];
  const isAlone = [...asked, sent(12, comment(2, "Slow", withdrawn)), acknowledged(12)];
  assert.equal(now(12, isAlone).is, "away", "a question waits for the person");
});

test("words that the person took back are not shown as a step of the agent", () => {
  const before = [...begun, sent(13, reply(3, 1)), acknowledged(13)];
  const facts = [...before, sent(14, reply(3, 1, withdrawn)), acknowledged(14)];
  const works = now(15, facts);
  assert.equal("step" in works && works.step?.words, "Moved.");
});

const minute = fc.integer({ min: 10, max: 59 });
const answers = ["working", "done", "question", "declined"] as const;
// Why: each comment is only sent, or also read, or also answered, all within its own minute.
const conversation = fc.uniqueArray(
  fc.record({ minute, came: fc.constantFrom("sent", "read", ...answers) }),
  { maxLength: 5, selector: (one) => one.minute },
);
const presences = fc.record({
  isListening: fc.boolean(),
  heard: minute,
  said: fc.option(minute, { nil: undefined }),
});

test("the head never contradicts the rows, the connection or the clock", async () => {
  await fc.assert(
    fc.property(conversation, presences, minute, (comments, { isListening, heard, said }, last) => {
      const facts = comments.flatMap(({ minute: batch, came }, index): Fact[] => [
        sent(batch, comment(index + 1, "Wider")),
        ...(came === "sent" ? [] : [acknowledged(batch)]),
        ...(came === "sent" || came === "read"
          ? []
          : [answered(batch, { comment: index + 1, batch }, came)]),
      ]);
      const own = said !== undefined && { step: { words: step.words, at: at(said) } };
      const { is } = now(last, facts, { isListening, lastHeard: at(heard), ...own });
      const rows = comments.map(({ came }) => came);
      const signs = comments.filter(({ came }) => came !== "sent").map((one) => one.minute);
      const isFresh = last - Math.max(said ?? 0, ...signs) < 5;
      const isAtWork = said !== undefined || rows.includes("working");
      const isWaiting = !isListening && rows.includes("sent");
      assert.equal(is === "works", isAtWork && isFresh);
      assert.equal(is === "unread", is !== "works" && isWaiting);
      assert.equal(is === "read", !isAtWork && isFresh && !isWaiting && rows.includes("read"));
      assert.ok(!isListening || ["works", "read", "listens"].includes(is), is);
      assert.ok(isListening || is !== "listens");
    }),
  );
});
