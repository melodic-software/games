import assert from "node:assert/strict";
import test from "node:test";

import combine from "./combine-pictures.tool.json" with { type: "json" };
import make from "./make-pictures.tool.json" with { type: "json" };

test("making and combining a round use the same generator settings", () => {
  assert.deepEqual(combine.settings, make.settings);
});
