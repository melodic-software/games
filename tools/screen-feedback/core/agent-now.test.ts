import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { type AgentNow, agentNow } from "./agent-now.ts";
import type { Presence } from "./contracts.ts";
import {
  acknowledged,
  at,
  calloutsReplaced,
  comment,
  id,
  page,
  replied,
  reply,
  requested,
  response,
  sent,
  withdrawn,
} from "./fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";
import { memoryStorage } from "./memory-storage.ts";

const nobody: Presence = { isListening: false, lastHeard: at(0) };
const now = (
  minute: number,
  events: readonly LogEvent[],
  ...presences: readonly Presence[]
): AgentNow =>
  agentNow(
    {
      presences: presences.length > 0 ? presences : [nobody],
      events,
      state: merge(emptyState, events),
    },
    Date.parse(at(minute)),
  );
const listening = (minute: number): Presence => ({ isListening: true, lastHeard: at(minute) });
const step = { text: "Running all tests", at: at(14) };

const first = sent(10, comment(1, "Wider"), comment(2, "Slow"));
const begun = [first, acknowledged(10), replied(12, { comment: 1, batch: 10 }, "in-progress")];
const finished = [
  ...begun,
  replied(13, { comment: 1, batch: 10 }, "done"),
  replied(14, { comment: 2, batch: 10 }, "declined"),
];

test("before anything was sent, only the connection counts", () => {
  assert.deepEqual(now(3, []), { is: "offline", lastActive: at(0) });
  assert.deepEqual(now(3, [], listening(0)), { is: "available" });
});

test("where no agent was yet, no time of one is told", async () => {
  const { openTab } = await openWithOneTab(memoryStorage());
  const { presences } = windowIn(openTab())();
  assert.deepEqual(presences, []);
  const unseen: Presence = { isListening: false };
  assert.deepEqual(now(3, [], unseen), { is: "offline" });
  assert.deepEqual(now(11, [first], unseen), { is: "sent", since: at(10) });
  assert.deepEqual(now(59, finished, unseen), { is: "offline", lastActive: at(14) });
});

test("an answer waits for the agent that asked, whoever else listens", () => {
  const asked = requested(1, "cards-1", page, "Planner");
  const answered = [asked, sent(10, response(2, 1, [{ question: "layout", answer: "cards" }]))];
  const painter = { ...listening(9), agent: "Painter" };
  const planner = { ...listening(9), agent: "Planner" };
  assert.equal(now(11, answered, painter).is, "sent");
  assert.equal(now(11, answered, painter, planner).is, "available");
  assert.equal(now(11, [first], painter).is, "available", "a comment is for everyone");
  const busy = { ...painter, step: { text: "Mixing", at: at(10) } };
  const step = { text: "Mixing" };
  assert.deepEqual(now(11, [asked], planner, busy), { is: "working", since: at(10), step });
});

test("what nobody has read says since when, and when an agent was last active", () => {
  assert.deepEqual(now(11, [first], { isListening: false, lastHeard: at(9) }), {
    is: "sent",
    since: at(10),
    lastActive: at(9),
  });
  assert.equal(now(41, [...finished, sent(40, reply(3, 1))]).is, "sent");
});

test("an agent works on what it said last, and only what it said counts as work", () => {
  assert.deepEqual(now(11, [first, acknowledged(10)]), { is: "read", since: at(10) });
  const working = now(13, begun);
  assert.deepEqual([working.is, "step" in working && working.step?.comment], ["working", id(1)]);
  assert.deepEqual(now(15, begun, { isListening: false, lastHeard: at(14), step }), {
    is: "working",
    since: at(14),
    step: { text: step.text },
  });
  assert.equal(now(13, begun, listening(12)).is, "working", "it can listen beside its work");
  assert.equal(now(13, [...begun, sent(13, comment(4, "Blue"))]).is, "working");
});

test("work without a sign for five minutes is no longer claimed", () => {
  assert.equal(now(16, begun).is, "working");
  const late = now(17, begun);
  assert.deepEqual([late.is, "since" in late && late.since], ["not-responding", at(12)]);
  assert.equal(now(20, begun, { isListening: false, lastHeard: at(19) }).is, "not-responding");
  assert.deepEqual(now(20, begun, listening(19)), { is: "available" }, "to listen is not to work");
});

test("who explains something is responding", () => {
  const read = [first, acknowledged(10)];
  assert.equal(now(16, read).is, "not-responding");
  assert.equal(now(16, [...read, calloutsReplaced(14, page, "Small")]).is, "read");
});

test("without anything to do, all that is known is when an agent was last active", () => {
  assert.deepEqual(now(59, finished, { isListening: false, lastHeard: at(14) }), {
    is: "offline",
    lastActive: at(14),
  });
  assert.equal(now(15, finished, { isListening: false, lastHeard: at(14), step }).is, "working");
  const asked = [first, acknowledged(10), replied(11, { comment: 1, batch: 10 }, "question")];
  const isAlone = [...asked, sent(12, comment(2, "Slow", withdrawn)), acknowledged(12)];
  assert.equal(now(12, isAlone).is, "offline", "a question waits for the person");
});

test("words that the person took back are not shown as a step of the agent", () => {
  const before = [...begun, sent(13, reply(3, 1)), acknowledged(13)];
  const events = [...before, sent(14, reply(3, 1, withdrawn)), acknowledged(14)];
  const working = now(15, events);
  assert.equal("step" in working && working.step?.text, "Moved.");
});

const asked = requested(9);
const responded = sent(10, response(2, 9, [{ question: "layout", answer: "cards" }]));
const question = sent(10, reply(3, 9));

test("who asks for feedback is responding, and then waits for the person", () => {
  const read = [first, acknowledged(10)];
  assert.equal(now(16, [...read, requested(14)]).is, "read");
  assert.equal(now(10, [asked]).is, "offline");
  assert.equal(now(10, [asked], listening(9)).is, "available");
});

test("a response is sent until the agent has read it, and then asks for nothing", () => {
  assert.deepEqual(now(11, [asked, responded], { isListening: false, lastHeard: at(9) }), {
    is: "sent",
    since: at(10),
    lastActive: at(9),
  });
  assert.equal(now(11, [asked, responded, acknowledged(10)]).is, "offline");
});

test("a question about a request is work until it is answered, whatever else was sent", () => {
  const read = [asked, question, acknowledged(10)];
  assert.deepEqual(now(11, read), { is: "read", since: at(10) });
  assert.equal(now(16, read).is, "not-responding");
  const later = sent(11, response(2, 9, [], { isFinished: true }));
  assert.equal(now(12, [...read, later, acknowledged(11)]).is, "read");
  assert.equal(now(12, [...read, replied(11, { comment: 9, batch: 10 }, "done")]).is, "offline");
  const back = [sent(11, reply(3, 9, withdrawn)), acknowledged(11)];
  assert.equal(now(12, [...read, ...back]).is, "offline");
});

test("a step about a request has words, and names no comment", () => {
  const events = [asked, responded, acknowledged(10)];
  const step = replied(11, { comment: 9, batch: 10 }, "in-progress", "Building the cards");
  assert.deepEqual(now(12, [...events, step]), {
    is: "working",
    since: at(11),
    step: { text: "Building the cards" },
  });
});

const minute = fc.integer({ min: 10, max: 59 });
const answers = ["in-progress", "done", "question", "declined"] as const;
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
      const events = comments.flatMap(({ minute: batch, came }, index): LogEvent[] => [
        sent(batch, comment(index + 1, "Wider")),
        ...(came === "sent" ? [] : [acknowledged(batch)]),
        ...(came === "sent" || came === "read"
          ? []
          : [replied(batch, { comment: index + 1, batch }, came)]),
      ]);
      const own = said !== undefined && { step: { text: step.text, at: at(said) } };
      const { is } = now(last, events, { isListening, lastHeard: at(heard), ...own });
      const rows = comments.map(({ came }) => came);
      const signs = comments.filter(({ came }) => came !== "sent").map((one) => one.minute);
      const isFresh = last - Math.max(said ?? 0, ...signs) < 5;
      const isAtWork = said !== undefined || rows.includes("in-progress");
      const isWaiting = !isListening && rows.includes("sent");
      assert.equal(is === "working", isAtWork && isFresh);
      assert.equal(is === "sent", is !== "working" && isWaiting);
      assert.equal(is === "read", !isAtWork && isFresh && !isWaiting && rows.includes("read"));
      assert.ok(!isListening || ["working", "read", "available"].includes(is), is);
      assert.ok(isListening || is !== "available");
    }),
  );
});
