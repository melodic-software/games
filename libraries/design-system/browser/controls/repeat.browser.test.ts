import assert from "node:assert/strict";
import { test } from "node:test";

import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openControls } from "#open-example.ts";

for (const set of ["light", "dark"] as const) {
  test(`repeat ${set}`, inBrowser, async (t) => {
    const faults: string[] = [];
    const once = async (at: number): Promise<void> => {
      const page = await openControls(t, { set, scale: 2 + (at + 1) / 1e6 });
      await offMiddle(page).catch((error: Error) => faults.push(error.message.slice(0, 90)));
      await page.close();
    };
    for (let at = 0; at < 100; at += 10) {
      await Promise.all(Array.from({ length: 10 }, (_, more) => once(at + more)));
    }
    assert.deepEqual(faults, []);
  });
}
