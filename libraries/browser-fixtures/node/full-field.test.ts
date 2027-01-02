import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

import { onScreen } from "./fixture-browser.ts";
import { fullFieldFaults } from "./full-field.ts";

const { inBrowser, openPage } = await onScreen(join(import.meta.dirname, "fixtures/lamp"));

test("A field whose lines could not be measured passed.", inBrowser, async (t) => {
  const page = await openPage(t, { width: 640, height: 480, page: "index.html" });
  await page.evaluate(() => {
    const field = document.createElement("textarea");
    field.ariaLabel = "Note";
    field.style.cssText = "border: 4px solid; padding: 0; line-height: normal";
    document.body.replaceChildren(field);
  });
  await assert.rejects(fullFieldFaults(page), /"Note" have no height of their own/);
});
