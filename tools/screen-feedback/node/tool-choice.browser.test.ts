import assert from "node:assert/strict";
import { test } from "node:test";

import type { Point } from "./fixtures/places.ts";
import { inBrowser, middle, stageWith } from "./fixtures/stage.ts";

test("a busy page gets no click that came after the choice of a tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await stageWith(
    cleanUp,
    '<button id="save" onclick="this.dataset.pressed = true">Save</button>',
  );
  const key = await person.look((root) => {
    const { x, y } = root.querySelector(".icon-spot")?.getBoundingClientRect() ?? new DOMRect();
    return { x: x + 2, y: y + 2 };
  });
  const save = await middle(page, "#save");
  const driver = await page.context().newCDPSession(page);
  const click = ({ x, y }: Point): Promise<unknown>[] =>
    (["mousePressed", "mouseReleased"] as const).map((type) =>
      driver.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }),
    );
  await page.evaluate(() => {
    setTimeout(() => {
      const end = performance.now() + 500;
      let now = 0;
      while (now < end) {
        now = performance.now();
      }
    });
  });
  await Promise.all([...click(key), ...click(save)]);
  await person.sees("Send now");
  assert.equal(await page.locator("#save").getAttribute("data-pressed"), null);
});
