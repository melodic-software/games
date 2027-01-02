import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Person } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { inBrowser, middle, type Stage, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const shift = 8;
interface Click extends Point {
  readonly modifiers?: number;
}

const stageWithKey = (cleanUp: AsyncDisposableStack): Promise<Stage> =>
  stageWith(
    cleanUp,
    `<button id="save" style="position: absolute; left: 400px; top: 300px"
      onclick="this.dataset.pressed = true">Save</button>`,
  );
async function keyOf(person: Person, selector: string): Promise<Point> {
  const places = await person.look((root) =>
    [".icon-spot", ".icon-ellipse", ".handle.bottom-right"].map((one) => {
      const shown = [...root.querySelectorAll(one)].find((key) => key.checkVisibility());
      const { x, y, width, height } = shown?.getBoundingClientRect() ?? new DOMRect();
      return [one, { x: x + width / 2, y: y + height / 2 }] as const;
    }),
  );
  const at = new Map(places).get(selector);
  assert.ok(at);
  return at;
}

async function clickWhileBusy(page: Page, clicks: readonly Click[]): Promise<void> {
  const driver = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    setTimeout(() => {
      const end = performance.now() + 500;
      let now = 0;
      while (now < end) {
        now = performance.now();
      }
    });
  });
  await Promise.all(
    clicks.flatMap((click) =>
      (["mousePressed", "mouseReleased"] as const).map((type) =>
        driver.send("Input.dispatchMouseEvent", { type, ...click, button: "left", clickCount: 1 }),
      ),
    ),
  );
}

suite("a busy page gets no click", { concurrency: 3 }, () => {
  async function outcome(page: Page, person: Person): Promise<unknown> {
    const size = await person.look((root) => {
      const { width, height } =
        root.querySelector<SVGGraphicsElement>(".mark .ink")?.getBBox() ?? new DOMRect();
      return [Math.round(width), Math.round(height)];
    });
    return [size, await page.locator("#save").getAttribute("data-pressed")];
  }

  test("that came after the choice of a tool", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWithKey(cleanUp);
    const key = await keyOf(person, ".icon-spot");
    await clickWhileBusy(page, [key, await middle(page, "#save")]);
    await person.sees("Send now");
    assert.equal(await page.locator("#save").getAttribute("data-pressed"), null);
  });

  for (const { held, height } of [
    { held: 0, height: 40 },
    { held: shift, height: 100 },
  ]) {
    test(`that draws an ellipse, with ${held ? "Shift" : "no key"} held`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWithKey(cleanUp);
      const save = await middle(page, "#save");
      const to = { x: Math.round(save.x), y: Math.round(save.y) };
      await useTool(page, person, "Ellipse");
      await person.press("Ellipse");
      await person.isOff("Ellipse");
      await clickWhileBusy(page, [
        await keyOf(person, ".icon-ellipse"),
        { x: to.x - 100, y: to.y - 40 },
        { ...to, modifiers: held },
      ]);
      await person.sees("An ellipse on");
      assert.deepEqual(await outcome(page, person), [[100, height], null]);
    });
  }

  for (const { held, size } of [
    { held: 0, size: [150, 100] },
    { held: shift, size: [200, 100] },
  ]) {
    test(`that moves a handle, with ${held ? "Shift" : "no key"} held`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWithKey(cleanUp);
      const save = await middle(page, "#save");
      const from = { x: Math.round(save.x) - 150, y: Math.round(save.y) - 100 };
      await useTool(page, person, "Ellipse");
      await byMouse(page, [from, { x: from.x + 100, y: from.y + 50 }], nowhere);
      await person.sees("An ellipse on");
      await clickWhileBusy(page, [
        await keyOf(person, ".handle.bottom-right"),
        { x: from.x + 150, y: from.y + 100, modifiers: held },
      ]);
      const wanted = [size, null];
      assert.deepEqual(await valueAtLast(() => outcome(page, person), wanted), wanted);
    });
  }
});
