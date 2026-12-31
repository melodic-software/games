import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";

test("a slow hand reaches what a theme offers, with all motion on", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/next");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  async function pressSlowly(name: string): Promise<void> {
    await person.goToKey(name);
    const { x, y } = await person.look((root) => {
      const { left, top, width, height } =
        root.activeElement?.getBoundingClientRect() ?? new DOMRect();
      return { x: left + width / 2, y: top + height / 2 };
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await setTimeout(300);
    await page.mouse.up();
    await setTimeout(300);
  }
  await pressSlowly("Themes");
  await pressSlowly("More for Neutral");
  await page.mouse.wheel(0, 40);
  await pressSlowly("Duplicate");
  await person.sees("Saved: Neutral 2");
  await pressSlowly("Use the theme Neutral 2");
  await person.sees("Neutral 2: yours");
  const chosen = await person.look((root) =>
    [...root.querySelectorAll('.theme-key[aria-pressed="true"] .theme-name')].map(
      ({ textContent }) => textContent,
    ),
  );
  assert.deepEqual(chosen, ["Neutral 2"]);
});

test("each control of the window says what it does", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const person = await personAt(await open("/next"));
  await person.press("Themes");
  await person.press("Save as");
  const [all, silent] = await person.look((root) => {
    const controls = [
      ...root.querySelectorAll<HTMLElement>('[aria-label="Themes"] :is(button, input)'),
    ];
    const outside = controls.filter((one) => one.checkVisibility() && !one.closest(".row"));
    return [
      outside.length,
      outside.filter(({ title }) => title === "").map((one) => one.outerHTML),
    ];
  });
  assert.ok(Number(all) > 15, String(all));
  assert.deepEqual(silent, []);
});
