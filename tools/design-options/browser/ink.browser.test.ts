import assert from "node:assert/strict";
import { test } from "node:test";

import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openRoundPage, press } from "../node/fixtures/open-round.ts";

const views = { overview: "", question: "2", answer: "PageDown 2", result: "r" };

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`letters stand in the middle of what carries them at ${scale}`, inBrowser, async (t) => {
    const { page } = await openRoundPage(t, undefined, scale);
    for (const [view, keys] of Object.entries(views)) {
      if (keys) {
        await press(page, keys);
      }
      await page.waitForTimeout(300);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        assert.deepEqual(await offMiddle(page), [], `${view}, ${colorScheme}`);
      }
    }
  });
}
