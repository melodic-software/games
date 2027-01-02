import assert from "node:assert/strict";
import { test } from "node:test";

import { stageAt } from "./fixtures/callouts.ts";
import { inBrowser, standAtMark } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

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

interface ScrollArea {
  readonly name: string;
  readonly inside?: string;
}
for (const [size, textSize] of [
  [{ width: 320, height: 640 }, 100],
  [{ width: 320, height: 640 }, 160],
  [{ width: 390, height: 844 }, 100],
  [{ width: 640, height: 400 }, 100],
] as const) {
  const name = `${size.width} x ${size.height}, text ${textSize} %`;
  test(`an open conversation scrolls in one area, ${name}`, inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageAt(cleanUp, "/page", size);
    await ask({ word: "set", scope: "user", name: "textSize", value: textSize });
    await person.press("Whole page");
    await person.write("Wider");
    await page.keyboard.press("Control+Enter");
    await person.seesNoLonger("Send now");
    const [{ id }] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: id });
    const text = "A long answer. ".repeat(60);
    await ask({ word: "reply", replies: [{ comment: "c1", status: "question", text }] });
    const isCollapsed = await person.look((root) =>
      root.querySelector(".desk")?.hasAttribute("data-collapsed"),
    );
    if (isCollapsed) {
      await person.press("Expand");
    }
    await person.press("1");
    await person.seesKey("Send now");
    const areas = (): Promise<ScrollArea[]> =>
      person.look((root) => {
        const doesScroll = (one: Element): boolean =>
          /auto|scroll/.test(getComputedStyle(one).overflowY) &&
          one.checkVisibility() &&
          one.scrollHeight > one.clientHeight + 1;
        return [...root.querySelectorAll(".desk, .desk *")].filter(doesScroll).map((one) => {
          let around = one.parentElement;
          while (around && !doesScroll(around)) {
            around = around.parentElement;
          }
          return { name: one.className, ...(around && { inside: around.className }) };
        });
      });
    assert.deepEqual(await valueAtLast(areas, [{ name: "talk" }]), [{ name: "talk" }]);
    const reach = await person.look((root) =>
      [".editor textarea", ".editor footer .go", ".desk > footer .send button"].map((one) => {
        const { top, bottom } = root.querySelector(one)?.getBoundingClientRect() ?? new DOMRect();
        return bottom > top && top >= 0 && bottom <= innerHeight;
      }),
    );
    assert.deepEqual(reach, [true, true, true], "the field and the keys are in the window");
  });
}
