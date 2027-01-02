import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestOptions, test } from "node:test";

import type { BrowserContext, Page } from "playwright-core";

import type { Person } from "./fixtures/person.ts";
import { pressInSettings } from "./fixtures/stage.ts";
import { groundOf } from "./fixtures/themes-window.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Hosted {
  readonly profile: BrowserContext;
  open(path: string): Promise<{ page: Page; person: Person }>;
}

export function testThemes(
  here: TestOptions,
  openHosted: (cleanUp: AsyncDisposableStack) => Promise<Hosted>,
): void {
  test("a hosted page keeps a copy of a theme and exports it", here, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, profile } = await openHosted(cleanUp);
    await profile.addInitScript(() => void Reflect.deleteProperty(window, "showSaveFilePicker"));
    const { page, person } = await open("/page");
    await pressInSettings(person, "Themes");
    await person.pressByKeyboard("More for Light");
    await person.pressByKeyboard("Duplicate");
    await person.sees("Saved: Light 2");
    await person.pressByKeyboard("More for Light 2");
    const saved = page.waitForEvent("download");
    await person.pressByKeyboard("Export");
    const file = await saved;
    assert.equal(file.suggestedFilename(), "light-2.json");
    const { name, values } = JSON.parse(readFileSync(await file.path(), "utf8"));
    const wanted = { palette: "own", colorScheme: "light" };
    assert.deepEqual({ name, values }, { name: "Light 2", values: wanted });
    await person.seesNoKey("Set as repository default");
  });

  test("one press of a key counts once", here, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openHosted(cleanUp);
    const { page, person } = await open("/page");
    await pressInSettings(person, "Themes");
    const isOpen = (): Promise<string | null | undefined> =>
      person.look((root) => root.activeElement?.ariaExpanded);
    await person.goToKey("Customize theme");
    const states: unknown[] = [];
    for (const key of ["Enter", "Enter", "Space", "Space", "Enter"]) {
      await page.keyboard.press(key);
      states.push(await isOpen());
    }
    await person.goToKey("Shadow");
    await page.keyboard.press("ArrowRight");
    states.push(await person.look((root) => root.activeElement?.ariaValueNow));
    assert.deepEqual(states, ["true", "false", "true", "false", "true", "110"]);
  });

  test("the keyboard stays in the window when the pressed key goes away", here, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openHosted(cleanUp);
    const { page, person } = await open("/page");
    const staysAfter: Record<string, string | null> = {};
    const note = async (what: string): Promise<void> => {
      staysAfter[what] = await person.look(({ activeElement }) =>
        activeElement === null ? "" : activeElement.ariaLabel,
      );
    };
    await pressInSettings(person, "Themes");
    await person.pressByKeyboard("Save as");
    await page.keyboard.press("Enter");
    await person.pressByKeyboard("More for My neutral");
    await person.pressByKeyboard("Delete");
    await person.seesNoKey("More for My neutral");
    await note("Delete");
    await person.press("Undo");
    await person.seesKey("More for My neutral");
    await person.seesNoKey("Undo");
    await note("Undo");
    await person.pressByKeyboard("Customize theme");
    await person.pressByKeyboard("Compare");
    await person.goToKey("Shadow");
    await page.keyboard.press("ArrowRight");
    await person.pressByKeyboard("Copy to B");
    await person.sees("Both are the same");
    await note("Copy to B");
    await person.pressByKeyboard("Reset theme");
    await person.seesNoKey("Reset theme");
    await note("Reset theme");
    assert.deepEqual(staysAfter, {
      Delete: "Settings",
      Undo: "Settings",
      "Copy to B": "Settings",
      "Reset theme": "Settings",
    });
    await page.keyboard.press("Escape");
    await person.seesNoLonger("Contrast: AA");
  });

  test("a look is compared with another one for as long as X is down", here, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openHosted(cleanUp);
    const { page, person } = await open("/page");
    await pressInSettings(person, "Themes");
    const neutral = await groundOf(person);
    const light = "#f3f5ee";
    const wears = async (wanted: string): Promise<void> =>
      assert.equal(await valueAtLast(() => groundOf(person), wanted), wanted);
    await person.pressByKeyboard("Use the theme Light");
    await person.sees("Hold X: Neutral");
    await wears(light);
    await page.keyboard.down("x");
    await wears(neutral);
    await page.keyboard.up("x");
    await wears(light);
    await person.pressByKeyboard("Customize theme");
    await person.pressByKeyboard("Compare");
    await person.pressByKeyboard("Put another preset in B");
    await person.pressByKeyboard("Neutral");
    await person.goToKey("Shadow");
    await page.keyboard.down("x");
    await wears(neutral);
    await page.keyboard.up("x");
    await wears(light);
    await person.goToKey("Find a value");
    await person.write("depth of");
    await person.seesNoLonger("Opacity");
  });
}
