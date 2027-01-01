import assert from "node:assert/strict";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { comment } from "./fixtures/stage.ts";

test("measure the tooltip of a row of a menu", async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  await page.setViewportSize({ width: 1280, height: 800 });
  const person = await personAt(page);
  await comment(page, person, "#save");
  const all: string[] = [];
  for (const name of ["Place", "Sort"]) {
    for (const isSlow of [false, true]) {
      await person.press(name);
      if (isSlow) {
        await page.waitForTimeout(600);
      }
      await person.look((root) => {
        const noted: string[] = [];
        Reflect.set(globalThis, "noted", noted);
        for (const kind of [
          "pointermove",
          "pointerleave",
          "pointerdown",
          "focusin",
          "focusout",
          "keydown",
          "wheel",
        ]) {
          root.addEventListener(
            kind,
            ({ target }) => {
              const one = target instanceof Element ? target : undefined;
              noted.push(
                `${Math.round(performance.now())} ${kind} ${one?.className} ${one?.getAttribute("aria-description")}`,
              );
            },
            true,
          );
        }
      });
      const at = await person.look((root) => {
        const {
          x = 0,
          y = 0,
          width = 0,
          height = 0,
        } = root.querySelector(".menu-row")?.getBoundingClientRect() ?? {};
        return { x: x + width / 2, y: y + height / 2 };
      });
      await page.mouse.move(at.x, at.y, { steps: 3 });
      for (const _ of [1, 2, 3, 4, 5]) {
        await page.waitForTimeout(200);
        const now = await person.look((root) => {
          const tip = root.querySelector(".tip");
          const noted = Reflect.get(globalThis, "noted").splice(0).join("; ");
          return `open ${tip?.matches(":popover-open")} ${tip?.textContent} ${JSON.stringify(tip?.getBoundingClientRect())} ${noted}`;
        });
        all.push(`${name} slow ${isSlow}: ${now}`);
      }
      await page.keyboard.press("Escape");
      await page.mouse.move(5, 5);
      await page.waitForTimeout(700);
    }
  }
  t.diagnostic(all.join("\n"));
  assert.ok(all.length > 0);
});
