import assert from "node:assert/strict";
import { test } from "node:test";

import type { DesignAnswer, Verdict } from "../../core/answer.ts";
import { plannedOption, plannedQuestion } from "../../node/fixtures/prepared-round.ts";
import { picturesOf, sentenceFor } from "./confirmation-page.ts";

const water = plannedQuestion([
  ...["a", "b", "c", "d"].map((id) => plannedOption(id)),
  plannedOption("today", { isToday: true }),
]);
const answerWith = (verdicts: Readonly<Record<string, Verdict>>): DesignAnswer => {
  const options = Object.entries(verdicts).map(([id, verdict]) => ({ id, verdict }));
  return { questions: [{ id: "water", options }] } as unknown as DesignAnswer;
};
const seenWith = (verdicts: Readonly<Record<string, Verdict>>): readonly string[] =>
  picturesOf([water], answerWith(verdicts)).map(({ option: { id } }) => id);

test("The last page showed one Almost between the pictures with a Yes and left out two others.", () => {
  assert.deepEqual(seenWith({ a: "yes", b: "almost", c: "almost", d: "yes" }), ["a", "d"]);
  assert.deepEqual(seenWith({ a: "no", b: "almost", c: "almost" }), ["b", "c"]);
  assert.deepEqual(seenWith({ a: "no" }), ["a", "b", "c", "d"], "today is never asked about");
});

test("The last page left out every No.", () => {
  const says = (verdicts: Readonly<Record<string, Verdict>>): string =>
    sentenceFor(water, answerWith(verdicts));
  assert.equal(
    says({ a: "yes", b: "almost", c: "no", d: "no" }),
    "Yes to a. Almost to b. No to c and d.",
  );
  assert.equal(says({ a: "no" }), "No to a.");
  assert.equal(says({}), "No answer yet.");
});
