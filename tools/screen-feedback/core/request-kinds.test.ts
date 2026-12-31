import assert from "node:assert/strict";
import test from "node:test";

import { asks, changedRequest } from "./fixtures/changed-request.ts";
import type { Ask } from "./generated/feedback-request.ts";
import type { Given } from "./request-kinds/kind.ts";
import { kindOf } from "./request-kinds.ts";

type Said = Omit<Given, "ask">;
const askWith = (kind: keyof typeof asks, changes: object = {}): Ask =>
  ({ ...asks[kind], ...changes }) as unknown as Ask;
const whyNot = (ask: Ask, given: Said) =>
  kindOf(ask).whyNotAnswered(ask, { ask: ask.id, ...given });
function answers(ask: Ask, given: Said): void {
  assert.equal(whyNot(ask, given), undefined, JSON.stringify(given));
}
function lacks(ask: Ask, given: Said, reason: RegExp, allowed?: string): void {
  const fault = whyNot(ask, given);
  assert.match(fault?.reason ?? "answered", reason, JSON.stringify(given));
  assert.equal(fault?.allowed, allowed);
}

const comment = [{ words: "Here" }];
const silentComment = [{ words: " " }];
const ids = "fast, calm, loud";

test("one option answers, and own words stand in its place", () => {
  const ask = askWith("one");
  answers(ask, { answer: "calm" });
  answers(ask, { words: "Neither" });
  answers(ask, { comments: comment });
  lacks(ask, {}, /missing/, ids);
  lacks(ask, { words: " ", comments: silentComment }, /missing/, ids);
  lacks(ask, { answer: "slow" }, /"slow" is no option/, ids);
  lacks(ask, { answer: "slow", words: "Slower" }, /"slow" is no option/, ids);
  lacks(ask, { answer: ["calm"] }, /is no option/, ids);
});

test("an option that needs words or a mark is no answer without them", () => {
  const [fast, calm, loud] = asks.one.of;
  const of = [{ ...fast, needs: "words" }, { ...calm, needs: "mark" }, loud];
  for (const [ask, chosen] of [
    [askWith("one", { of }), (id: string) => id],
    [askWith("some", { of }), (id: string) => ["loud", id]],
  ] as const) {
    lacks(ask, { answer: chosen("fast") }, /"fast" needs words/);
    lacks(ask, { answer: chosen("fast"), comments: silentComment }, /"fast" needs words/);
    answers(ask, { answer: chosen("fast"), words: "Because" });
    answers(ask, { answer: chosen("fast"), comments: comment });
    lacks(ask, { answer: chosen("calm"), words: "There" }, /"calm" needs a comment/);
    answers(ask, { answer: chosen("calm"), comments: silentComment });
  }
});

test("a person can approve with a comment, and request changes with one", () => {
  const [step] = changedRequest("approve", {}).steps;
  const [ask] = step.asks ?? [];
  assert.ok(ask);
  answers(ask, { answer: "approve" });
  answers(ask, { answer: "approve", words: "The title can still grow" });
  answers(ask, { answer: "approve", comments: comment });
  lacks(ask, { answer: "request-changes" }, /"request-changes" needs words/);
  answers(ask, { answer: "request-changes", words: "The button is too pale" });
  answers(ask, { answer: "request-changes", comments: comment });
});

test("some options answer when they are as many as asked for", () => {
  const ask = askWith("some", { least: 2, most: 2 });
  answers(ask, { answer: ["fast", "loud"] });
  answers(ask, { words: "None of them" });
  answers(ask, { answer: [], comments: comment });
  lacks(ask, {}, /missing/, ids);
  lacks(ask, { answer: [] }, /missing/, ids);
  lacks(ask, { answer: "fast" }, /no list/);
  lacks(ask, { answer: ["fast", "slow"] }, /"slow" is no option/, ids);
  lacks(ask, { answer: ["fast", "fast"] }, /"fast" is chosen twice/);
  lacks(ask, { answer: ["fast"] }, /is 1/, "2 to 2");
  lacks(ask, { answer: ["fast", "calm", "loud"] }, /is 3/, "2 to 2");
  answers(askWith("some"), { answer: ["fast", "calm", "loud"] });
});

test("own words stand in place of a missing option, but never make room for one more", () => {
  const ask = askWith("some", { least: 2, most: 2 });
  answers(ask, { answer: ["fast"], words: "And a slow one" });
  lacks(ask, { answer: ["fast", "calm", "loud"], words: "All" }, /is 3/, "1 to 2");
});

test("a number answers inside its range and on its steps, and own words stand in its place", () => {
  const ask = askWith("number");
  const range = "a number, at least 0, at most 1, in steps of 0.1 from 0";
  for (const answer of [0, 0.1, 0.3, 0.1 + 0.2, 0.7, 1]) {
    answers(ask, { answer });
  }
  answers(ask, { words: "As before" });
  answers(ask, { comments: comment });
  lacks(ask, {}, /missing/, range);
  lacks(ask, { answer: 1.1 }, /outside/, range);
  lacks(ask, { answer: -0.1 }, /outside/, range);
  lacks(ask, { answer: Number.NaN }, /outside/, range);
  lacks(ask, { answer: 0.35 }, /between two steps/, range);
  lacks(ask, { answer: "0.3" }, /no number/, range);
});

test("words are answered with words, also with those of a comment", () => {
  const ask = askWith("words");
  answers(ask, { words: "It is calm" });
  answers(ask, { comments: comment });
  lacks(ask, {}, /missing/);
  lacks(ask, { words: "\n", comments: silentComment }, /missing/);
  lacks(ask, { answer: "calm", words: "Calm" }, /takes no "answer"/);
});

test("a mark is answered with a comment, and words alone are none", () => {
  const ask = askWith("mark");
  answers(ask, { comments: silentComment });
  lacks(ask, {}, /missing/);
  lacks(ask, { words: "At the top", comments: [] }, /missing/);
  lacks(ask, { answer: 1, comments: comment }, /takes no "answer"/);
});
