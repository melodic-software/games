import assert from "node:assert/strict";
import test from "node:test";

import capture from "./capture.tool.json" with { type: "json" };
import link from "./check-link.tool.json" with { type: "json" };
import text from "./check-text.tool.json" with { type: "json" };

test("page checks use the capture browser, link size and initial wait where applicable", () => {
  for (const card of [link, text]) {
    assert.equal(card.settings.browser.default, capture.settings.browser.default);
  }
  assert.equal(link.input.properties.size.default, capture.input.properties.size.default);
  assert.equal(text.input.properties.wait.default, capture.input.properties.wait.default);
});
