import assert from "node:assert/strict";
import test from "node:test";

import { heardAfter, inBrowser, openExample } from "../example/open-example.ts";

test("After a wheel was turned, the game under it heard no key.", inBrowser, async (t) => {
  const page = await openExample(t);
  for (const name of ["Direction of the light", "Strength of the light"]) {
    const slider = page.getByRole("slider", { name });
    const before = await slider.getAttribute("aria-valuenow");
    await slider.dragTo(slider, { targetPosition: { x: 40, y: 10 } });
    assert.notEqual(await slider.getAttribute("aria-valuenow"), before, "it was turned");
    assert.deepEqual(await heardAfter(page, "w", "a"), ["w", "a"]);
  }
  const wheel = page.getByRole("slider", { name: "Direction of the light" });
  await wheel.focus();
  await wheel.click();
  assert.ok(await wheel.evaluate((one) => one.matches(":focus")), "who had the keyboard keeps it");
});
