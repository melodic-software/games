import assert from "node:assert/strict";
import { test } from "node:test";

import { ringFaults } from "@melodic-software/browser-fixtures/focus-ring.ts";
import { inkOn, offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openPanel } from "./fixtures/open-example.ts";

const fields = ".value-panel :is(button:not([disabled]), input, [role=slider])";

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`letters stand in the middle of what carries them at ${scale}`, inBrowser, async (t) => {
    for (const set of ["light", "dark"] as const) {
      const page = await openPanel(t, { count: 4, scale, set });
      assert.deepEqual(await offMiddle(page), [], set);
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
  const page = await openPanel(t, { count: 2, set: "light" });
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
test("the sign that clears a search takes the place of its key hint", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2 });
  const search = page.locator(".finder input");
  const hint = page.locator(".finder-field kbd");
  assert.equal(await hint.isVisible(), true);
  await search.fill("Value");
  await search.blur();
  assert.equal(await hint.isVisible(), false);
  const { x = 0, y = 0, width = 0, height = 0 } = (await search.boundingBox()) ?? {};
  await page.mouse.click(x + width - 16, y + height / 2);
  assert.equal(await search.inputValue(), "");
  await search.blur();
  assert.equal(await hint.isVisible(), true);
});
test("the pointer changes no field", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2 });
  const painted = await page.locator(".value-panel :is(.number-window, .finder input)").all();
  assert.ok(painted.length > 1);
  for (const field of painted) {
    const ground = (): Promise<string> =>
      field.evaluate((one) => getComputedStyle(one).backgroundColor);
    const atRest = await ground();
    assert.notEqual(atRest, "rgba(0, 0, 0, 0)");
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
