import assert from "node:assert/strict";
import test from "node:test";

import { heardAfter, inBrowser, openExample } from "#open-example.ts";

test("After a wheel was turned, the game under it heard no key.", inBrowser, async (t) => {
  const page = await openExample(t);
  const picture = (slider: ReturnType<typeof page.getByRole>): Promise<string> =>
    slider.locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
      await new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted)));
      return canvas.toDataURL();
    });
  for (const name of ["Direction of the light", "Strength of the light"]) {
    const slider = page.getByRole("slider", { name });
    const before = await slider.getAttribute("aria-valuenow");
    const beforePicture = name === "Direction of the light" ? await picture(slider) : null;
    await slider.dragTo(slider, { targetPosition: { x: 40, y: 10 } });
    assert.notEqual(await slider.getAttribute("aria-valuenow"), before, "it was turned");
    if (beforePicture !== null) {
      assert.notEqual(
        await picture(slider),
        beforePicture,
        "its ribs are painted where it stands now",
      );
    }
    assert.deepEqual(await heardAfter(page, "w", "a"), ["w", "a"]);
  }
  const thumbwheel = page.getByRole("slider", { name: "Direction of the light" });
  await thumbwheel.focus();
  await thumbwheel.click();
  assert.ok(
    await thumbwheel.evaluate((one) => one.matches(":focus")),
    "who had the keyboard keeps it",
  );
});
