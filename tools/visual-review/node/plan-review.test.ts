import assert from "node:assert/strict";
import test from "node:test";

import { type Caption, planReview } from "./plan-review.ts";

const plan = (captions: readonly Caption[]) =>
  planReview({
    before: ["dark-lamp.png", "door.png", "light-lamp.png", "panel/gate.png", "roof.png"],
    after: ["dark-lamp.png", "door.png", "light-lamp.png", "panel/gate.png", "window.png"],
    captions,
    isSame: (name) => ["dark-lamp.png", "panel/gate.png"].includes(name),
    addressOf: (side, name) => `${side}/${name}`,
  });

test("only what changed is shown, and one picture in several colors is one change", () => {
  assert.deepEqual(
    plan([]).map(({ picture, pairs }) => [picture, pairs.map(({ scheme }) => scheme)]),
    [
      ["door", [undefined]],
      ["lamp", ["light", "dark"]],
      ["roof", [undefined]],
      ["window", [undefined]],
    ],
  );
});

test("a picture that is new or gone has one side", () => {
  const sides = plan([])
    .filter(({ picture }) => ["roof", "window"].includes(picture))
    .flatMap(({ pairs }) => pairs.map(({ before, after }) => [before, after]));
  assert.deepEqual(sides, [
    ["before/roof.png", undefined],
    [undefined, "after/window.png"],
  ]);
});

test("pictures with words come first, in their order, also when they are the same", () => {
  const area = { x: 1, y: 2, width: 3, height: 4 };
  const changes = plan([
    { picture: "window", title: "New window" },
    { picture: "panel/gate", words: "Nothing moved.", area },
  ]);
  assert.deepEqual(
    changes.map(({ title, words }) => [title, words]),
    [
      ["New window", ""],
      ["panel/gate", "Nothing moved."],
      ["door", ""],
      ["lamp", ""],
      ["roof", ""],
    ],
  );
  assert.deepEqual(changes[1]?.area, area);
});

test("words for a picture that is not there are refused", () => {
  assert.throws(() => plan([{ picture: "dor" }]), { message: /picture dor\./, exitCode: 2 });
});
