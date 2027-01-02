import assert from "node:assert/strict";
import { test } from "node:test";

import { ringFaults } from "@melodic-software/browser-fixtures/focus-ring.ts";
import { inkOn, offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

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
test("both lines of a list with changes stand in the middle of its tab", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2, scale: 2 });
  const number = page.locator(".value-panel .number-window input").first();
  await number.fill("10");
  await number.press("Enter");
  await page.getByRole("radio", { name: /1 modified/ }).waitFor();
  assert.deepEqual(await offMiddle(page), []);
});
test("the words in the head of a group share one middle line", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2, scale: 2 });
  const number = page.locator(".value-panel .number-window input").first();
  await number.fill("10");
  await number.press("Enter");
  await page.locator(".group-changed", { hasText: "1 modified" }).waitFor();
  const words = (await inkOn(page)).filter(({ name }) => name.endsWith(",group-head"));
  const [first, second] = words.filter(({ kind }) => kind === "letter");
  assert.ok(first && second);
  assert.ok(Math.abs(first.down - second.down) <= 1, `${first.down} and ${second.down}`);
});
test("a wrong number has the frame of every wrong field on a light page", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2 });
  await page.emulateMedia({ colorScheme: "light" });
  const frames = await page.locator(".value-panel input").evaluateAll((fields) =>
    fields.map((field) => {
      field.ariaInvalid = "true";
      const framed = field.closest(".number-window") ?? field;
      return /rgb\([^)]*\)/.exec(getComputedStyle(framed).boxShadow)?.[0];
    }),
  );
  assert.ok(frames.length > 1 && frames[0]);
  assert.equal(new Set(frames).size, 1, frames.join());
});
test("the pointer changes no field", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2 });
  for (const field of await page
    .locator(".value-panel .number-window, .value-panel .finder")
    .all()) {
    const ground = (): Promise<string> =>
      field.evaluate((one) => getComputedStyle(one).backgroundColor);
    const atRest = await ground();
    await field.hover();
    assert.equal(await ground(), atRest);
  }
});
for (const scale of [1, 2]) {
  test(`every field has the same ring at ${scale}`, inBrowser, async (t) => {
    const page = await openPanel(t, { count: 2, scale });
    assert.deepEqual(await ringFaults(page, fields), []);
  });
}
