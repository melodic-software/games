import assert from "node:assert/strict";
import test from "node:test";

import { withTodaysNames } from "./format-names.ts";

test("a document inside another one gets the name of today too", () => {
  const before = { format: "look-round", talks: [{ format: "look-talk", version: 1 }] };
  assert.deepEqual(withTodaysNames(before), {
    format: "design-round",
    talks: [{ format: "design-round-message", version: 1 }],
  });
});
