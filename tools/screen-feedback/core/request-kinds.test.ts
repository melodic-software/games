import assert from "node:assert/strict";
import test from "node:test";

import { changedRequest, questions } from "./fixtures/changed-request.ts";
import type { Question } from "./generated/feedback-request.ts";
import type { Given } from "./request-kinds/kind.ts";
import { kindOf } from "./request-kinds.ts";

type Said = Omit<Given, "question">;
const questionWith = (kind: keyof typeof questions, changes: object = {}): Question =>
  ({ ...questions[kind], ...changes }) as unknown as Question;
const whyNot = (question: Question, given: Said) =>
  kindOf(question).whyNotAnswered(question, { question: question.id, ...given });
function answers(question: Question, given: Said): void {
  assert.equal(whyNot(question, given), undefined, JSON.stringify(given));
}
function lacks(question: Question, given: Said, reason: RegExp, allowed?: string): void {
  const fault = whyNot(question, given);
  assert.match(fault?.reason ?? "answered", reason, JSON.stringify(given));
  assert.equal(fault?.allowed, allowed);
}

const comment = [{ text: "Here" }];
const silentComment = [{ text: " " }];
const ids = "fast, calm, loud";

test("one option answers, and own words stand in its place", () => {
  const question = questionWith("single-select");
  answers(question, { answer: "calm" });
  answers(question, { text: "Neither" });
  answers(question, { comments: comment });
  lacks(question, {}, /missing/, ids);
  lacks(question, { text: " ", comments: silentComment }, /missing/, ids);
  lacks(question, { answer: "slow" }, /"slow" is not an option/, ids);
  lacks(question, { answer: "slow", text: "Slower" }, /"slow" is not an option/, ids);
  lacks(question, { answer: ["calm"] }, /is not an option/, ids);
});

test("an option that needs words or a mark is no answer without them", () => {
  const [fast, calm, loud] = questions["single-select"].options;
  const options = [{ ...fast, needs: "text" }, { ...calm, needs: "mark" }, loud];
  for (const [question, chosen] of [
    [questionWith("single-select", { options }), (id: string) => id],
    [questionWith("multi-select", { options }), (id: string) => ["loud", id]],
  ] as const) {
    lacks(question, { answer: chosen("fast") }, /"fast" needs text/);
    lacks(question, { answer: chosen("fast"), comments: silentComment }, /"fast" needs text/);
    answers(question, { answer: chosen("fast"), text: "Because" });
    answers(question, { answer: chosen("fast"), comments: comment });
    lacks(question, { answer: chosen("calm"), text: "There" }, /"calm" needs a comment/);
    answers(question, { answer: chosen("calm"), comments: silentComment });
  }
});

test("a person can approve with a comment, and request changes with one", () => {
  const [step] = changedRequest("approve", {}).steps;
  const [question] = step.questions ?? [];
  assert.ok(question);
  answers(question, { answer: "approve" });
  answers(question, { answer: "approve", text: "The title can still grow" });
  answers(question, { answer: "approve", comments: comment });
  lacks(question, { answer: "request-changes" }, /"request-changes" needs text/);
  answers(question, { answer: "request-changes", text: "The button is too pale" });
  answers(question, { answer: "request-changes", comments: comment });
});

test("some options answer when they are as many as asked for", () => {
  const question = questionWith("multi-select", { minItems: 2, maxItems: 2 });
  answers(question, { answer: ["fast", "loud"] });
  answers(question, { text: "None of them" });
  answers(question, { answer: [], comments: comment });
  lacks(question, {}, /missing/, ids);
  lacks(question, { answer: [] }, /missing/, ids);
  lacks(question, { answer: "fast" }, /not a list/);
  lacks(question, { answer: ["fast", "slow"] }, /"slow" is not an option/, ids);
  lacks(question, { answer: ["fast", "fast"] }, /"fast" is chosen twice/);
  lacks(question, { answer: ["fast"] }, /is 1/, "2 to 2");
  lacks(question, { answer: ["fast", "calm", "loud"] }, /is 3/, "2 to 2");
  answers(questionWith("multi-select"), { answer: ["fast", "calm", "loud"] });
});

test("own words stand in place of a missing option, but never make room for one more", () => {
  const question = questionWith("multi-select", { minItems: 2, maxItems: 2 });
  answers(question, { answer: ["fast"], text: "And a slow one" });
  lacks(question, { answer: ["fast", "calm", "loud"], text: "All" }, /is 3/, "1 to 2");
});

test("a number answers inside its range and on its steps, and own words stand in its place", () => {
  const question = questionWith("number");
  const range = "a number, at least 0, at most 1, in steps of 0.1 from 0";
  for (const answer of [0, 0.1, 0.3, 0.1 + 0.2, 0.7, 1]) {
    answers(question, { answer });
  }
  answers(question, { text: "As before" });
  answers(question, { comments: comment });
  lacks(question, {}, /missing/, range);
  lacks(question, { answer: 1.1 }, /outside/, range);
  lacks(question, { answer: -0.1 }, /outside/, range);
  lacks(question, { answer: Number.NaN }, /outside/, range);
  lacks(question, { answer: 0.35 }, /between two steps/, range);
  lacks(question, { answer: "0.3" }, /not a number/, range);
});

test("words are answered with words, also with those of a comment", () => {
  const question = questionWith("text");
  answers(question, { text: "It is calm" });
  answers(question, { comments: comment });
  lacks(question, {}, /missing/);
  lacks(question, { text: "\n", comments: silentComment }, /missing/);
  lacks(question, { answer: "calm", text: "Calm" }, /takes no "answer"/);
});

test("a mark is answered with a comment, and words alone are none", () => {
  const question = questionWith("mark");
  answers(question, { comments: silentComment });
  lacks(question, {}, /missing/);
  lacks(question, { text: "At the top", comments: [] }, /missing/);
  lacks(question, { answer: 1, comments: comment }, /takes no "answer"/);
});
