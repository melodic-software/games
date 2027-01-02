import assert from "node:assert/strict";
import { test } from "node:test";

import { fieldFaults, heldFaults } from "@melodic-software/browser-fixtures/forced-colors.ts";
import { fullFieldFaults } from "@melodic-software/browser-fixtures/full-field.ts";
import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openRoundPage, press } from "../node/fixtures/open-round.ts";

const views = [
  { view: "start", keys: "", words: "1. " },
  { view: "answering", keys: "2", words: "Question 1 of 2" },
  { view: "answering", keys: "PageDown 2", words: "Question 2 of 2" },
  { view: "result", keys: "r", words: "" },
];

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`letters stand in the middle of what carries them at ${scale}`, inBrowser, async (t) => {
    const { page } = await openRoundPage(t, undefined, { scale });
    for (const { view, keys, words } of views) {
      if (keys) {
        await press(page, keys);
      }
      const shown = page.locator(`.round[data-view="${view}"]`);
      await shown.getByText(words).filter({ visible: true }).first().waitFor();
      await page.waitForTimeout(300);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        assert.deepEqual(await offMiddle(page), [], `${view} ${words}, ${colorScheme}`);
      }
    }
  });
}

test("Words ran to the edge of a field, and went on a held key.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  for (const { view, keys } of views.slice(1)) {
    await press(page, keys);
    await page.locator(`.round[data-view="${view}"]`).waitFor();
    assert.deepEqual(await fullFieldFaults(page), [], view);
    assert.deepEqual(await fieldFaults(page), [], view);
    assert.deepEqual(await heldFaults(page), [], view);
    await page.emulateMedia({ forcedColors: "none" });
  }
  await press(page, "Escape");
  await page.locator(".cell .pane").first().click();
  await page.locator(".pin-card .field").waitFor();
  assert.deepEqual(await fullFieldFaults(page), [], "a spot");
  await page.emulateMedia({ forcedColors: "active" });
  const pin = page.locator('.pin[aria-pressed="true"]');
  const lookOf = (): Promise<readonly string[]> =>
    pin.evaluate((one) => {
      const { color, backgroundColor } = getComputedStyle(one);
      return [color, backgroundColor];
    });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  const atRest = await lookOf();
  await pin.hover();
  await page.waitForTimeout(300);
  assert.deepEqual(await lookOf(), atRest, "a chosen spot under the mouse");
});
