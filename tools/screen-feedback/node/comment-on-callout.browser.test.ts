import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { setTimeout } from "node:timers/promises";

import type { Box } from "../core/contracts.ts";
import { about, inBrowser, isApart, type Stage, stageAt } from "./fixtures/callouts.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const nowhere: Box = { x: 0, y: 0, width: 0, height: 0 };

suite("a comment on a callout", { concurrency: 3 }, () => {
  const pressTwice = async ({ page, person }: Stage, name: string): Promise<void> => {
    const keys = await person.look((root) =>
      [...root.querySelectorAll("button")]
        .filter((one) => one.checkVisibility({ visibilityProperty: true }))
        .map((one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return { name: one.ariaLabel, x: x + width / 2, y: y + height / 2 };
        }),
    );
    const key = keys.find((one) => one.name === name);
    assert.ok(key, name);
    await page.mouse.dblclick(key.x, key.y);
  };

  test("a second quick press does not reach what comes to lie there", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/next");
    const { page, person, explain } = stage;
    await page.evaluate(() => {
      document.body.innerHTML =
        '<button id="wide" style="position: fixed; inset: 0; width: 100%">Delete all</button>';
      for (const type of ["pointerdown", "click"]) {
        document.querySelector("#wide")?.addEventListener(type, (event) => {
          (event.currentTarget as Element).textContent += "!";
        });
      }
    });
    const pageSays = () => page.locator("#wide").textContent();
    await explain(about("#wide"));
    await person.press("Callout A");
    await person.sees("About #wide");
    await pressTwice(stage, "Make callout A small");
    await person.seesNoLonger("About #wide");
    assert.equal(await pageSays(), "Delete all");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "");
    await page.mouse.dblclick(400, 60);
    assert.equal(await pageSays(), "Delete all!!!!");
  });

  test("two quick presses on a key of a card still lead to the field", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/next");
    const { page, person, explain } = stage;
    await person.press("Fold");
    await explain(about("#save"));
    await person.sees("About #save");
    await pressTwice(stage, "Comment on callout A");
    await person.sees("Add");
    await person.write("Agreed");
    const said = () =>
      person.look((root) => root.querySelector<HTMLTextAreaElement>(".editor textarea")?.value);
    assert.equal(await valueAtLast(said, "Agreed"), "Agreed");
    await page.keyboard.press("Escape");
    await person.seesNoLonger("Add");
    await person.sees("About #save");
  });

  test("the count of what is away leaves the editor, wherever that goes", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, explain } = await stageAt(cleanUp, "/next");
    await person.press("Fold");
    await explain(about("#save"), about("#nowhere"));
    await person.sees("Callouts out of view: 1");
    const boxes = () =>
      person.look((root) =>
        [".callouts-more", ".editor", ".editor h2"].map((selector) => {
          const { x, y, width, height } =
            root.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
          return { x, y, width, height };
        }),
      );
    const isFree = async () => {
      const [count = nowhere, editor = nowhere] = await boxes();
      return count.width > 0 && editor.width > 0 && isApart(count, editor);
    };
    const [atFirst] = await boxes();
    await person.press("Comment on callout A");
    await person.sees("Add");
    await setTimeout(500);
    for (const corner of [
      { x: 20, y: 700 },
      { x: 1260, y: 20 },
      { x: 20, y: 20 },
    ]) {
      const [, , { x, y } = nowhere] = await boxes();
      await page.mouse.move(x + 5, y + 5);
      await page.mouse.down();
      await page.mouse.move(corner.x, corner.y, { steps: 4 });
      await page.mouse.up();
      assert.equal(await valueAtLast(isFree, true), true, JSON.stringify([corner, await boxes()]));
    }
    await person.press("Close");
    const again = async () => (await boxes())[0];
    assert.deepEqual(await valueAtLast(again, atFirst), atFirst, "the place is free again");
  });
});
