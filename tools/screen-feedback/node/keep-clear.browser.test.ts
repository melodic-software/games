import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Person } from "./fixtures/person.ts";
import { inBrowser, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const withField =
  '<p>A message</p><textarea id="field" style="position: fixed; left: 10%; width: 80%; bottom: 0; height: 90px"></textarea>';
const keepFieldClear = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const field = document.querySelector("#field");
    Object.assign(globalThis, {
      screenFeedback: {
        onReady(feedback: { keepClear(box: DOMRect | undefined): void }) {
          feedback.keepClear(field?.getBoundingClientRect());
        },
      },
    });
  });
const coversField = async (page: Page, person: Person): Promise<boolean> => {
  const field = await page.locator("#field").boundingBox();
  const panel = await person.look((root) => {
    const { y, bottom } = root.querySelector(".desk")?.getBoundingClientRect() ?? new DOMRect();
    return { y, bottom };
  });
  return field !== null && panel.bottom > field.y && panel.y < field.y + field.height;
};

suite("a page with a place of its own", () => {
  test("on a phone, the collapsed panel leaves that place free", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, withField, 390);
    assert.equal(await valueAtLast(() => coversField(page, person), true), true);
    await keepFieldClear(page);
    assert.equal(await valueAtLast(() => coversField(page, person), false), false);
    await person.press("Expand");
    await person.press("Collapse");
    assert.equal(await valueAtLast(() => coversField(page, person), false), false);
  });

  test("keys go to the page again once the panel is collapsed by mouse", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, "<p>A game</p>");
    await page.evaluate(() => {
      const heard: string[] = [];
      Object.assign(globalThis, { heard });
      addEventListener("keydown", ({ key }) => heard.push(key));
    });
    const heard = (): Promise<unknown> => page.evaluate(() => Reflect.get(globalThis, "heard"));
    await person.press("Settings");
    await page.keyboard.press("ArrowLeft");
    assert.deepEqual(await heard(), [], "a panel in use keeps its keys");
    await person.press("Collapse");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("p");
    assert.deepEqual(await heard(), ["ArrowLeft", "p"]);
    await person.pressByKeyboard("Expand");
    await person.pressByKeyboard("Collapse");
    assert.equal(await person.focused(), "Expand");
  });
});
