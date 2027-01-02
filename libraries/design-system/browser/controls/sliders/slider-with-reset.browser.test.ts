import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

test("After going back to the usual value, the keyboard was nowhere.", inBrowser, async (t) => {
  const page = await openExample(t);
  const run = page.getByRole("slider", { name: "Strength of the light" });
  const back = page.getByRole("button", { name: "Usual strength" });
  await run.focus();
  await page.keyboard.press("ArrowRight");
  await page.getByText("71 percent").waitFor();
  await back.focus();
  await page.keyboard.press("Enter");
  assert.equal(await run.getAttribute("aria-valuenow"), "50");
  assert.ok(await run.evaluate((one) => one.matches(":focus")));
  assert.ok(await back.isHidden(), "nothing is left to put back");
});

test("The grip stood above the middle of its track.", inBrowser, async (t) => {
  const page = await openExample(t);
  const run = page.getByRole("slider", { name: "Strength of the light" });
  const offMiddle = await run.evaluate((one) => {
    const [track, grip] = [".slider-run", ".slider-thumb"].map((part) => {
      const { top, bottom } = one.querySelector(part)?.getBoundingClientRect() ?? new DOMRect();
      return (top + bottom) / 2;
    });
    return Math.abs(Number(grip) - Number(track));
  });
  assert.ok(offMiddle < 0.1, `${offMiddle} px off the middle`);
});
