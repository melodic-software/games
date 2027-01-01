import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Comment } from "../core/generated/feedback-log.ts";
import { readSelectors } from "../core/selectors.ts";
import { boxAround, type Size } from "../core/shapes.ts";
import type { Person } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { cards, inBrowser, middle, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byKeys } from "./fixtures/ways.ts";

const sizeOfStroke = (person: Person): Promise<Size> =>
  person.look((root) => {
    const { width, height } =
      root.querySelector<SVGGraphicsElement>(".drawing .ink")?.getBBox() ?? new DOMRect();
    return { width: Math.round(width), height: Math.round(height) };
  });
const sizesOfMarks = (person: Person): Promise<Size[]> =>
  person.look((root) =>
    [...root.querySelectorAll<SVGGraphicsElement>(".mark .ink")]
      .map((one) => one.getBBox())
      .map(({ width, height }) => ({ width: Math.round(width), height: Math.round(height) })),
  );
const shapesOf = ({ target }: Pick<Comment, "target">): unknown[] =>
  target.map(({ selector }) => {
    const { shape } = readSelectors(selector);
    const { width, height } = boxAround(shape?.points ?? []);
    return [shape?.kind, width, height];
  });
const rowAround = (person: Person): Promise<string[]> =>
  person.look((root) =>
    [
      ...(root.activeElement?.closest('[role="toolbar"]')?.querySelectorAll("button:enabled") ??
        []),
    ].map((key) => key.ariaLabel ?? ""),
  );
async function tabTo({ keyboard }: Page, person: Person, name: string, key = "Tab"): Promise<void> {
  const passed: string[] = [];
  for (let presses = 0; presses < 40; presses += 1) {
    const focused = await person.focused();
    if (focused.startsWith(name)) {
      return;
    }
    passed.push(focused.slice(0, 30));
    const isInRow = (await rowAround(person)).some((one) => one.startsWith(name));
    await keyboard.press(isInRow ? "ArrowRight" : key);
  }
  assert.fail(`Tab does not lead to ${name}, only to ${passed.join(" | ")}`);
}

suite("change marks", { concurrency: 3 }, () => {
  test(
    "Shift counts as it is when the drag ends, also while words are written",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageWith(cleanUp, cards);
      const { keyboard, mouse } = page;
      const { x, y } = await middle(page, "#north");
      const from = { x: Math.round(x) - 200, y: Math.round(y) };
      const below = { ...from, y: from.y + 200 };
      const [wide, square] = [
        { width: 120, height: 40 },
        { width: 120, height: 120 },
      ];
      async function drag(from: Point, isHeldAtEnd: boolean): Promise<void> {
        await mouse.move(from.x, from.y);
        await mouse.down();
        await mouse.move(from.x + 120, from.y + 40);
        assert.deepEqual(await sizeOfStroke(person), wide);
        await keyboard.down("Shift");
        assert.deepEqual(await sizeOfStroke(person), square);
        if (!isHeldAtEnd) {
          await keyboard.up("Shift");
          assert.deepEqual(await sizeOfStroke(person), wide);
        }
        await mouse.up();
        await keyboard.up("Shift");
      }
      await useTool(page, person, "Point");
      await drag(from, false);
      await person.sees("Add");
      await mouse.move(from.x + 120, from.y + 40);
      await mouse.down();
      await mouse.move(from.x + 150, from.y + 40);
      await keyboard.down("Shift");
      assert.deepEqual(await sizesOfMarks(person), [{ width: 150, height: 50 }]);
      await keyboard.up("Shift");
      assert.deepEqual(await sizesOfMarks(person), [{ width: 150, height: 40 }]);
      await keyboard.press("Escape");
      await mouse.up();
      assert.deepEqual(await sizesOfMarks(person), [wide]);
      await useTool(page, person, "Point");
      await drag(below, true);
      await person.sees("and 1 more");
      await person.write("Too wide");
      await useTool(page, person, "Ellipse");
      await drag({ ...from, y: from.y - 40 }, true);
      await person.sees("An ellipse on");
      await person.press("Send all");
      const [{ comments }] = (await ask({ word: "listen" })).batches;
      assert.deepEqual(comments.map(shapesOf), [
        [
          ["rectangle", 120, 40],
          ["rectangle", 120, 120],
        ],
        [["ellipse", 120, 120]],
      ]);
    },
  );

  for (const width of [1280, 360]) {
    test(
      `marks are drawn, changed, cleared, hidden and brought back with the keyboard, at ${width} px`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person, ask } = await stageWith(cleanUp, cards, width);
        const { keyboard } = page;
        async function use(name: string, key?: string): Promise<void> {
          await tabTo(page, person, name, key);
          await keyboard.press("Enter");
        }
        const marksAre = async (
          ...sizes: readonly (readonly [number, number])[]
        ): Promise<void> => {
          const wanted = sizes.map(([across, down]) => ({ width: across, height: down }));
          assert.deepEqual(await valueAtLast(() => sizesOfMarks(person), wanted), wanted);
        };
        await use("Other shapes");
        await use("Ellipse", "ArrowDown");
        await person.mayMark();
        const middleOfWindow = { x: width / 2, y: 400 };
        const corner = { x: middleOfWindow.x - 64, y: 160 };
        await byKeys(page, [corner, { x: corner.x + 128, y: corner.y + 64 }], middleOfWindow);
        await person.sees("Add");
        await person.write("Too wide");
        await marksAre([128, 64]);

        await tabTo(page, person, "Resize the mark");
        await keyboard.press("ArrowRight");
        await marksAre([129, 64]);
        await keyboard.press("Shift+ArrowDown");
        await marksAre([129, 74]);
        await keyboard.press("Control+KeyZ");
        await marksAre([129, 64]);
        await tabTo(page, person, "Move the mark", "Shift+Tab");
        const before = await person.pinAt("1");
        await keyboard.press("Shift+ArrowRight");
        const moved = { ...before, x: before.x + 10 };
        assert.deepEqual(await valueAtLast(() => person.pinAt("1"), moved), moved);

        await use("Clear marks", "Shift+Tab");
        await marksAre();
        assert.equal(await person.words("Comment"), "Too wide");
        await use("Undo");
        await person.sees("An ellipse on");
        await marksAre([129, 64]);
        await use("Delete", "Shift+Tab");
        await person.seesNoLonger("Too wide");
        await marksAre();
        await use("Settings", "Shift+Tab");
        await use("Undo");
        await person.sees("An ellipse on");
        assert.equal(await person.words("Comment"), "Too wide");
        await use("Add\n");
        await person.seesNoLonger("Send now");

        if (width < 480) {
          await use("Unfold");
        }
        await use("1");
        await use("Hide this mark", "Shift+Tab");
        await person.shows([]);
        await use("Show this mark", "Shift+Tab");
        await person.shows(["1"]);
        await keyboard.press("Escape");
        await use("Send all");
        const [{ comments }] = (await ask({ word: "listen" })).batches;
        assert.deepEqual(comments.map(shapesOf), [[["ellipse", 129, 64]]]);
      },
    );
  }
});
