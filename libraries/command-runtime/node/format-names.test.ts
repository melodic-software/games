import assert from "node:assert/strict";
import test from "node:test";

import { withTodaysNames } from "./format-names.ts";

test("a document inside another one gets the name of today too", () => {
  const before = { format: "picture-round", briefs: [{ format: "picture-brief", version: 1 }] };
  assert.deepEqual(withTodaysNames(before), {
    format: "image-round",
    briefs: [{ format: "image-brief", version: 1 }],
  });
});
