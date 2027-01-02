import assert from "node:assert/strict";
import { test } from "node:test";

import type { Person } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { groundOf, openThemes } from "./fixtures/themes-window.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const neutral = "#f5f5f6";
const light = "#f3f5ee";

async function lists(person: Person, wanted: readonly string[]): Promise<void> {
  const rows = (): Promise<(string | null)[]> =>
    person.look((root) =>
      [...root.querySelectorAll(".row")]
        .filter((one) => one.checkVisibility())
        .map((one) => one.querySelector(".row-name")?.textContent ?? null),
    );
  assert.deepEqual(await valueAtLast(rows, [...wanted]), wanted);
}

test(
  "the theme before is seen for as long as X is down, and nothing is kept",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, openAnother, wears, keeps } = await openThemes(cleanUp);
    const { person: other } = await openAnother();
    await page.bringToFront();
    await person.pressByKeyboard("Use the theme Light");
    await person.sees("Hold X: Neutral");
    await wears(light);
    await page.keyboard.down("x");
    await wears(neutral);
    await keeps({ theme: "Light" });
    assert.equal(await groundOf(other), light);
    await page.keyboard.up("x");
    await wears(light);
    await page.keyboard.down("x");
    await wears(neutral);
    await page.keyboard.press("Escape");
    await wears(light);
    await page.keyboard.up("x");
  },
);

test(
  "a value is found by a part of its name, and only the changed ones can be listed",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, keeps } = await openThemes(cleanUp);
    await person.pressByKeyboard("Customize theme");
    await person.goToKey("Shadow");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await keeps({ shadow: 100 });
    await page.keyboard.press("/");
    await person.write("depth");
    await lists(person, ["Shadow", "Button depth", "Opacity"]);
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowRight");
    await keeps({ shadow: 110 });
    await page.keyboard.press("Escape");
    await person.sees("Colors from");
    await person.pressByKeyboard("Modified");
    await lists(person, ["Shadow"]);
    await person.goToKey("Find a value");
    await person.write("nothing such");
    await person.sees('No value is called "nothing such".');
    await person.pressByKeyboard("Show every value");
    await person.pressByKeyboard("Modified");
    await lists(person, ["Shadow"]);
    await person.goToKey("Shadow");
    await page.keyboard.press("ArrowLeft");
    await keeps({ shadow: 100 });
    await lists(person, ["Shadow"]);
    await page.keyboard.press("Tab");
    await lists(person, []);
  },
);

test("two looks are compared, and each is worn whole", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, wears, keeps } = await openThemes(cleanUp);
  await person.pressByKeyboard("Use the theme Light");
  await person.sees("Light: built-in");
  await person.pressByKeyboard("Customize theme");
  await person.goToKey("Shadow");
  await page.keyboard.press("ArrowRight");
  await keeps({ theme: "Light", shadow: 110 });
  await page.keyboard.press("b");
  await person.sees("Hold to see B");
  await person.seesKey("Complementary");
  const [tray = 0, foot = 0] = await person.look((root) => {
    const own = root.querySelector(".compare-tray:not([hidden])");
    return [own, own?.parentElement].map((one) => {
      const { paddingLeft = "", paddingRight = "" } = one ? getComputedStyle(one) : {};
      return (
        (one?.clientWidth ?? 0) - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight)
      );
    });
  });
  assert.ok(tray > 0 && Math.abs(foot - tray) <= 1, `the presets take ${tray} of ${foot}`);
  assert.equal(await groundOf(person), "#f3f5ee");
  await person.pressByKeyboard("Put another preset in B");
  await person.pressByKeyboard("Neutral");
  await person.goToKey("Shadow");
  await page.keyboard.down("x");
  await wears(neutral);
  await keeps({ theme: "Light", shadow: 110 });
  await page.keyboard.up("x");
  await wears(light);
  await person.look((root) => root.querySelector<HTMLElement>(".slot-b")?.focus());
  await page.keyboard.press("Enter");
  await wears(neutral);
  await person.sees("Neutral: built-in");
  await keeps({});
  await person.look((root) => root.querySelector<HTMLElement>(".slot-a")?.focus());
  await page.keyboard.press("Enter");
  await wears(light);
  await keeps({ theme: "Light", shadow: 110 });
});
