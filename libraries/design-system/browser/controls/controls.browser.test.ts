import assert from "node:assert/strict";
import { test } from "node:test";

import { ringFaults } from "@melodic-software/browser-fixtures/focus-ring.ts";
import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openControls } from "#open-example.ts";

import { iconNames } from "./icon.ts";

const schemes = ["light", "dark"] as const;
const keys = "button:not([disabled]), input, textarea, [role=slider]";

for (const colorScheme of schemes) {
  for (const scale of [1, 1.25, 1.5, 2]) {
    test(`letters and drawings on ${colorScheme} controls at ${scale}`, inBrowser, async (t) => {
      const page = await openControls(t, { colorScheme, scale });
      assert.deepEqual(await offMiddle(page), []);
    });
  }
  test(
    `a ${colorScheme} key keeps its words in the middle while it is held`,
    inBrowser,
    async (t) => {
      const page = await openControls(t, { colorScheme });
      for (const name of ["Save", "Send"]) {
        await page.getByRole("button", { name, exact: true }).first().hover();
        await page.mouse.down();
        assert.deepEqual(await offMiddle(page), [], name);
        await page.mouse.up();
      }
    },
  );
  test(`every ${colorScheme} control has the same ring`, inBrowser, async (t) => {
    const page = await openControls(t, { colorScheme });
    assert.deepEqual(await ringFaults(page, keys), []);
  });
}

test("each drawing stands in the middle of its square", inBrowser, async (t) => {
  const page = await openControls(t);
  const off = await page.evaluate(async (names) => {
    const { icon }: typeof import("./icon.ts") = await import(
      `${location.origin}/controls/icon.ts`
    );
    return names.flatMap((name) => {
      const drawn = icon(name);
      document.body.append(drawn);
      const { x, y, width, height } = drawn.getBBox();
      const [across, down] = [x + width / 2 - 8, y + height / 2 - 8];
      return Math.hypot(across, down) > 0.2 ? [`${name}: ${across}, ${down}`] : [];
    });
  }, iconNames);
  assert.deepEqual(off, []);
});
