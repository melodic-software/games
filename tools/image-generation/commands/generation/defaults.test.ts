import assert from "node:assert/strict";
import test from "node:test";

import views from "../multi-view/make-views.tool.json" with { type: "json" };
import combine from "./combine-pictures.tool.json" with { type: "json" };
import make from "./make-pictures.tool.json" with { type: "json" };

test("making and combining a round use the same maker settings", () => {
  assert.deepEqual(combine.settings, make.settings);
});

test("changing views keeps the same model choices and redrawing count", () => {
  assert.deepEqual(views.settings.models.default, make.settings.models.default);
  assert.equal(views.settings.looks.default, make.settings.looks.default);
});
