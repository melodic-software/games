import assert from "node:assert/strict";
import { test } from "node:test";

import { stageAt } from "./fixtures/callouts.ts";
import { inBrowser, standAtMark } from "./fixtures/stage.ts";

test(
  "in a small window the editor stays inside at each edge, also while it grows",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const size = { width: 480, height: 640 };
    const { page, person, ask } = await stageAt(cleanUp, "/next", size);
    await standAtMark(ask);
    await person.press("Point");
    await person.mark(100, 60);
    await person.write("One");
    const editor = () =>
      person.look((root) => {
        const { left, top, right, bottom } =
          root.querySelector(".editor")?.getBoundingClientRect() ?? new DOMRect();
        const title = root.querySelector(".editor h2")?.getBoundingClientRect() ?? new DOMRect();
        return { left, top, right, bottom, x: title.x + 10, y: title.y + title.height / 2 };
      });
    const corners = [
      [0, 0],
      [480, 0],
      [480, 640],
      [0, 640],
    ] as const;
    for (const [x, y] of corners) {
      const before = await editor();
      await page.mouse.move(before.x, before.y);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.up();
      const { left, top, right, bottom } = await editor();
      assert.ok(left >= 0 && top >= 0 && right <= size.width && bottom <= size.height);
      const [across, down] = [
        x === 0 ? left : size.width - right,
        y === 0 ? top : size.height - bottom,
      ];
      assert.ok(across <= 12 && down <= 12, `it is at the edge: ${across}, ${down}`);
    }
    for (let line = 0; line < 12; line += 1) {
      await page.keyboard.press("Shift+Enter");
    }
    await person.write("end");
    const { top, bottom } = await editor();
    assert.ok(top >= 0 && bottom <= size.height, `it grew to ${top}, ${bottom}`);
    await person.press("Close");
    await person.seesNoLonger("Send now");
    await page.keyboard.press("Escape");
    await person.isOff("Point");
    await person.sees("One");
  },
);

test("in a narrow window the panel stays inside while a comment grows", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await stageAt(cleanUp, "/next", { width: 360, height: 640 });
  await person.press("Point");
  await person.mark(100, 60);
  for (let line = 0; line < 12; line += 1) {
    await page.keyboard.press("Shift+Enter");
  }
  await person.write("end");
  const inside = await person.look((root) =>
    [".desk", ".desk > footer", ".editor footer .go"].map((one) => {
      const { top, bottom } = root.querySelector(one)?.getBoundingClientRect() ?? new DOMRect();
      return top >= 0 && bottom > 0 && bottom <= innerHeight;
    }),
  );
  assert.deepEqual(inside, [true, true, true]);
});
