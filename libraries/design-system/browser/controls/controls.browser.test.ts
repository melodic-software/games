import assert from "node:assert/strict";
import { test } from "node:test";

import { ringFaults } from "@melodic-software/browser-fixtures/focus-ring.ts";
import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openControls } from "#open-example.ts";

import { iconNames } from "./icon.ts";

const sets = ["light", "dark"] as const;
const keys = "button:not([disabled]), input, textarea, [role=slider]";

for (const set of sets) {
  for (const scale of [1, 1.25, 1.5, 2]) {
    test(`letters and drawings on ${set} controls at ${scale}`, inBrowser, async (t) => {
      const page = await openControls(t, { set, scale });
      assert.deepEqual(await offMiddle(page), []);
    });
  }
  test(`a ${set} key keeps its words in the middle while it is held`, inBrowser, async (t) => {
    const page = await openControls(t, { set });
    for (const name of ["Save", "Send"]) {
      await page.getByRole("button", { name, exact: true }).first().hover();
      await page.mouse.down();
      assert.deepEqual(await offMiddle(page), [], name);
      await page.mouse.up();
    }
  });
  test(`every ${set} control has the same ring`, inBrowser, async (t) => {
    const page = await openControls(t, { set });
    assert.deepEqual(await ringFaults(page, keys), []);
  });
}

for (const forcedColors of ["none", "active"] as const) {
  test(
    `a key looks different at rest, under the pointer and held, forced colors ${forcedColors}`,
    inBrowser,
    async (t) => {
      const page = await openControls(t, { set: "light" });
      await page.emulateMedia({ forcedColors });
      for (const name of ["Save", "Send", "Undo Z", "Large"]) {
        const [button, choice] = (["button", "radio"] as const).map((role) =>
          page.getByRole(role, { name, exact: true }),
        );
        assert.ok(button && choice);
        const key = button.or(choice).first();
        const looks = [await key.screenshot()];
        await key.hover();
        looks.push(await key.screenshot());
        await page.mouse.down();
        looks.push(await key.screenshot());
        await page.mouse.up();
        await page.mouse.move(0, 0);
        assert.equal(new Set(looks.map((look) => look.toString("base64"))).size, 3, name);
      }
    },
  );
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
