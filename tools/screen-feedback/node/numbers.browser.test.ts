import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Frame, Page } from "playwright-core";

import { about, isApart, seen, stageAt } from "./fixtures/callouts.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { cards, inBrowser, middle, pressInSettings, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, byTouch, nowhere, type Way } from "./fixtures/ways.ts";

const wide = { x: 300, y: 420 };
async function drawEllipse(page: Page, person: Person, { x, y }: Point, way: Way = byMouse) {
  await way(
    page,
    [
      { x, y },
      { x: x + 160, y: y + 90 },
    ],
    nowhere,
  );
  await person.sees("Add");
}
async function addEllipse(page: Page, person: Person, at: Point, words: string): Promise<void> {
  await drawEllipse(page, person, at);
  await person.write(words);
  await person.press("Add");
  await person.seesNoLonger("Send now");
}
const fromTheEnd: Way = (page, points, before) => byMouse(page, points.toReversed(), before);
const placesNow = async (person: Person) => {
  const [card] = (await seen(person)).cards;
  const [number] = await boxesOfNumbers(person);
  return { card, number };
};
const boxesOfNumbers = (person: Person) =>
  person.look((root) =>
    [...root.querySelectorAll(".pin")]
      .filter((pin) => pin.checkVisibility())
      .map((pin) => {
        const { x, y, width, height } = pin.getBoundingClientRect();
        return { number: pin.textContent, x, y, width, height };
      }),
  );

suite("numbers", { concurrency: 3 }, () => {
  for (const tool of ["Ellipse", "Point", undefined]) {
    test(
      `a press on a number opens its comment, with ${tool ?? "no tool"}`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person } = await stageWith(cleanUp, cards);
        await page.evaluate(() => {
          document.addEventListener("click", () => {
            document.title = "pressed";
          });
        });
        await useTool(page, person, "Ellipse");
        await addEllipse(page, person, wide, "Too wide");
        if (tool) {
          await useTool(page, person, tool);
        } else {
          await person.isOff("Ellipse");
        }
        const { x, y } = await person.pinAt("1");
        await page.mouse.click(x, y);
        await person.sees("Send now");
        assert.equal(await person.words("Comment"), "Too wide");
        assert.equal(await page.title(), "Next", "the page heard no click");
        assert.deepEqual(await person.numbers(), ["1"], "nothing else was marked");
      },
    );
  }

  for (const way of [byMouse, byTouch]) {
    test(`a drag that starts on a number draws, ${way.name}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards);
      await useTool(page, person, "Ellipse");
      await addEllipse(page, person, wide, "Too wide");
      await useTool(page, person, "Ellipse");
      await drawEllipse(page, person, await person.pinAt("1"), way);
      assert.equal(await person.words("Comment"), "");
      await person.write("Another one");
      await person.press("Add");
      await person.shows(["1", "2"]);
    });
  }

  test("a double click on a number opens its comment and leaves the mark", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    await useTool(page, person, "Ellipse");
    await addEllipse(page, person, wide, "Too wide");
    const boxOfMark = () =>
      person.look((root) => {
        const { x, y, width, height } =
          root.querySelector(".mark .ink")?.getBoundingClientRect() ?? new DOMRect();
        return { x, y, width, height };
      });
    const before = await boxOfMark();
    const { x, y } = await person.pinAt("1");
    await page.mouse.dblclick(x, y);
    await person.sees("Send now");
    assert.equal(await person.words("Comment"), "Too wide");
    await page.mouse.move(x + 200, y + 100);
    assert.deepEqual(await boxOfMark(), before);
    assert.deepEqual(await person.numbers(), ["1"]);
  });

  test("the card of a callout leaves a number free", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/bays");
    await showCallouts(about("#row-3"));
    await person.sees("About #row-3");
    const first = await placesNow(person);
    assert.ok(first.card);
    const { x, y } = first.card;
    await useTool(page, person, "Ellipse");
    await drawEllipse(page, person, { x: x + 100, y: y + 40 }, fromTheEnd);
    await person.write("Too wide");
    await person.press("Add");
    const isFree = async (): Promise<boolean> => {
      const { card, number } = await placesNow(person);
      return card !== undefined && number !== undefined && isApart(card, number);
    };
    assert.equal(await valueAtLast(isFree, true), true);
  });

  test("a number that the panel covers takes no press", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    await person.press("Fold");
    await useTool(page, person, "Ellipse");
    await addEllipse(page, person, { x: 1000, y: 580 }, "Too wide");
    const { x, y } = await person.pinAt("1");
    await person.press("Unfold");
    await person.sees("Not sent");
    await page.mouse.click(x, y);
    await page.keyboard.press("Escape");
    await person.isOff("Ellipse");
    const isOpen = await person.look((root) => root.querySelector(".editor")?.checkVisibility());
    assert.equal(isOpen, false, "the comment stays closed");
  });

  test("a press on a number in a frame opens its comment", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/prototype");
    const person = await personAt(page);
    const inner = page.frames()[1] as Frame;
    const save = await inner.locator("#save").boundingBox();
    assert.ok(save);
    await person.press("Point");
    await person.mark(save.x + save.width / 2, save.y + save.height / 2);
    await person.write("Too small");
    await person.press("Add");
    await person.seesNoLonger("Send now");
    await page.mouse.click(save.x, save.y);
    await person.sees("Send now");
    assert.equal(await person.words("Comment"), "Too small");
  });

  test("numbers at the same place stand beside each other, and each opens", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    const { x, y } = await middle(page, "#north");
    for (const words of ["One", "Two", "Three"]) {
      await useTool(page, person, "Point");
      await person.mark(x, y);
      await person.write(words);
      await person.press("Add");
      await person.seesNoLonger("Send now");
    }
    await person.shows(["1", "2", "3"]);
    const boxes = await boxesOfNumbers(person);
    for (const [at, one] of boxes.entries()) {
      for (const other of boxes.slice(0, at)) {
        assert.ok(
          Math.abs(one.x - other.x) >= one.width || Math.abs(one.y - other.y) >= one.height,
          JSON.stringify(boxes),
        );
      }
    }
    for (const [number, words] of [
      ["1", "One"],
      ["3", "Three"],
      ["2", "Two"],
    ] as const) {
      const at = await person.pinAt(number);
      await page.mouse.click(at.x, at.y);
      assert.equal(await valueAtLast(() => person.words("Comment"), words), words);
      const isUnderEditor = await person.look((root) => {
        const own = root.querySelector(".editor .number")?.textContent;
        const pin = [...root.querySelectorAll(".pin")].find((one) => one.textContent === own);
        const [box, editor] = [pin, root.querySelector(".editor")].map((one) =>
          one?.getBoundingClientRect(),
        );
        return (
          !box ||
          !editor ||
          (box.right > editor.left &&
            box.left < editor.right &&
            box.bottom > editor.top &&
            box.top < editor.bottom)
        );
      });
      assert.equal(isUnderEditor, false, `number ${number} is under the editor`);
      await page.keyboard.press("Escape");
      await person.seesNoLonger("Send now");
    }
  });

  for (const [way, leave] of [
    ["Escape", (page: Page) => page.keyboard.press("Escape")],
    ["the cross", (_page: Page, person: Person) => person.press("Close")],
  ] as const) {
    test(`${way} drops a mark without words, and Undo brings it back`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageWith(cleanUp, cards);
      await useTool(page, person, "Ellipse");
      await drawEllipse(page, person, wide);
      await leave(page, person);
      await person.seesNoLonger("Not sent");
      await person.shows([]);
      await pressInSettings(person, "Undo");
      await person.sees("Send now");
      await person.press("Add");
      await person.seesNoLonger("Send now");
      await person.press("Send all");
      const [{ comments }] = (await ask({ word: "listen" })).batches;
      assert.equal(comments.length, 1);
      assert.match(comments[0].about, /^an ellipse/);
    });
  }
});
