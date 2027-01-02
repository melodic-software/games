import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

test("The hint of a quiet key had only a line below.", inBrowser, async (t) => {
  const page = await openExample(t);
  const shadowOf = (place: string): Promise<string> =>
    page
      .locator(place)
      .first()
      .evaluate((hint) => getComputedStyle(hint).boxShadow);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const shadows = [await shadowOf(".button kbd"), await shadowOf(".quiet-button kbd")];
    const shapes = shadows.map((shadow) => shadow.slice(shadow.indexOf(")") + 1).trim());
    assert.deepEqual(shapes, ["0px 0px 0px 1px inset", "0px 0px 0px 1px inset"], colorScheme);
  }
});
