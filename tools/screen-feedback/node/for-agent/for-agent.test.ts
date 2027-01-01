import assert from "node:assert/strict";
import { test } from "node:test";

import {
  acknowledged,
  comment,
  id,
  numbered,
  replied,
  sent,
  target,
} from "../../core/fixtures/conversation.ts";
import type { LogEvent } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import { explain } from "./explain.ts";
import { forAgent } from "./for-agent.ts";
import { nextOf } from "./hints.ts";

test("an agent on this computer gets the URL with its values", () => {
  const source = "http://localhost/find?q=marzipan";
  const about = comment(1, "Wider", { target: [{ ...target(31), source }] });
  const told = forAgent(
    { events: [sent(1, about)], numberedComments: numbered(1), places: {} },
    () => undefined,
  );
  assert.equal(told.comment(told.keyOf(id(1)))?.target[0]?.source, source);
});

const nextAfter = (...replies: readonly LogEvent[]): readonly string[] => {
  const asked = [sent(10, comment(1, "Wider"), comment(2, "Slower")), acknowledged(10)];
  const read = { events: [...asked, ...replies], numberedComments: numbered(1, 2), places: {} };
  return nextOf(forAgent(read, () => undefined));
};

test("an agent that has only asked back listens for the answer", () => {
  const first = replied(11, { comment: 1, batch: 10 }, "done");
  const second = replied(12, { comment: 2, batch: 10 }, "question", "Which one?");
  assert.deepEqual(nextAfter(first, second), ["listen"]);
});

test("the work that was begun comes before an older comment that was only read", () => {
  const second = replied(11, { comment: 2, batch: 10 }, "in-progress");
  assert.deepEqual(nextAfter(second), ["reply", "c2", "done"]);
});

test("of several marks the one that the person must be asked about is told", () => {
  const about = comment(1, "Wider", { target: [target(31), target(32)] });
  const told = forAgent(
    {
      events: [sent(1, about)],
      numberedComments: numbered(1),
      places: { [id(31)]: "gone", [id(32)]: "unsure" },
    },
    () => undefined,
  );
  assert.match(told.comment("c1")?.place ?? "", /^Its place is not sure/);
});

test("a history with unsent words names each comment that has them", () => {
  const refused = new Refused("not-sent-yet", id(1), [id(2), id(3)]);
  const { answer } = explain(refused, (one) => `c${Number(one.slice(-12))}`);
  assert.match(String(answer.refused), /not sent yet for c1, c2, c3\./);
});
