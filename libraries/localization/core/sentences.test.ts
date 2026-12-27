import assert from "node:assert/strict";
import test from "node:test";

import { sentencesOf } from "./sentences.ts";

test("A quotation with two sentences was cut into two points of a list.", () => {
  const said = 'The captain: "The wind turns. We can wait." It starts too late. Was it loud?';
  assert.deepEqual(sentencesOf(said), [
    'The captain: "The wind turns. We can wait."',
    "It starts too late.",
    "Was it loud?",
  ]);
  assert.deepEqual(sentencesOf("From 2.5 to 3.5 m."), ["From 2.5 to 3.5 m."]);
});
