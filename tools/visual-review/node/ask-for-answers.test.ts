import assert from "node:assert/strict";
import test from "node:test";

import type { Review } from "../core/review.ts";
import { requestFor } from "./ask-for-answers.ts";

const reviewOf = (...names: readonly string[]): Review => ({
  title: "Door with a bell",
  isCompared: true,
  changes: names.map((picture) => ({ picture, title: picture, words: "", pairs: [] })),
});

test("each change is asked about once, under a name that says which", () => {
  const { steps, values } = requestFor(reviewOf("Door", "garden/gate", "garden-gate"), "");
  assert.deepEqual(
    steps.map(({ id, page, sets }) => [id, page, sets]),
    [
      ["1-door", "#/Door", { change: "1" }],
      ["2-garden-gate", "#/garden%2Fgate", { change: "2" }],
      ["3-garden-gate", "#/garden-gate", { change: "3" }],
    ],
  );
  assert.deepEqual(values?.["change"], {
    kind: "choice",
    label: "Changes",
    start: "1",
    options: ["1", "2", "3"],
    css: "data-control-change",
  });
});

test("the first question says that marks are possible, and the others do not repeat it", () => {
  const { steps } = requestFor(reviewOf("door", "gate"), "");
  assert.deepEqual(
    steps.map(({ text }) => text),
    ["You can also mark a spot in a picture and comment on it.", undefined],
  );
});

test("a single change needs no way to others", () => {
  const { steps, values } = requestFor(reviewOf("door"), "");
  assert.deepEqual([values, steps[0].sets], [undefined, undefined]);
});

test("the same pictures are the same review, and other pictures another one", () => {
  const ids = ["one", "one", "two"].map((seen) => requestFor(reviewOf("door"), seen).id);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[0], ids[2]);
});

test("more changes than one review can ask about are refused", () => {
  const names = Array.from({ length: 21 }, (_, index) => `door-${index}`);
  assert.throws(() => requestFor(reviewOf(...names), ""), { message: /21 changes/, exitCode: 2 });
});
