import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Person } from "./fixtures/person.ts";
import { cards, inBrowser, middle, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const shapesInRow = (person: Person): Promise<(string | null)[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".tool-group > .tool")]
      .filter((key) => key.checkVisibility())
      .map((key) => key.ariaLabel),
  );

suite("other shapes", () => {
  test("a shape is chosen with the mouse while the page moves", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    assert.deepEqual(await shapesInRow(person), ["Rectangle"]);
    await person.press("Other shapes");
    await page.waitForTimeout(400);
    await person.press("Ellipse");
    await person.seesNoKey("Rectangle");
    await person.mayMark();
    const { x, y } = await middle(page, "#north");
    await page.mouse.move(x - 60, y - 20);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 20, { steps: 4 });
    await page.mouse.up();
    await person.sees("An ellipse on");
    await person.write("Wider");
    await person.press("Send now");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    assert.match(comments[0].about, /^an ellipse/);
    assert.deepEqual(await shapesInRow(person), ["Ellipse"], "the last shape keeps the key");
  });

  test("a shape is chosen with the keyboard, and Escape chooses none", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    await person.goToKey("Other shapes");
    await page.keyboard.press("Enter");
    await person.seesKey("Ellipse");
    await page.keyboard.press("Escape");
    await person.seesNoKey("Ellipse");
    assert.equal(await person.focused(), "Other shapes");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const chosen = ["Ellipse"];
    assert.deepEqual(await valueAtLast(() => shapesInRow(person), chosen), chosen);
    await person.mayMark();
  });
});
