import assert from "node:assert/strict";
import { test } from "node:test";

import { ringFaults } from "@melodic-software/browser-fixtures/focus-ring.ts";
import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openPanel } from "./fixtures/open-example.ts";

const fields = ".value-panel :is(button:not([disabled]), input, [role=slider])";

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`letters stand in the middle of what carries them at ${scale}`, inBrowser, async (t) => {
    const page = await openPanel(t, { count: 4, scale });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      assert.deepEqual(await offMiddle(page), [], colorScheme);
    }
  });
}
for (const scale of [1, 2]) {
  test(`every field has the same ring at ${scale}`, inBrowser, async (t) => {
    const page = await openPanel(t, { count: 2, scale });
    assert.deepEqual(await ringFaults(page, fields), []);
  });
}
