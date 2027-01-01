import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { onceFrom } from "./fixtures/build-once.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const placeOfKey = async (person: Person, name: string): Promise<DOMRect> => {
  const keys = await person.look((root) =>
    [...root.querySelectorAll("button")].map((key) => ({
      name: key.ariaLabel ?? key.textContent,
      box: key.getBoundingClientRect().toJSON() as DOMRect,
    })),
  );
  const key = keys.find((one) => one.name === name);
  assert.ok(key, name);
  return key.box;
};
const withSamples = onceFrom("../node/fixtures/driven-with-samples.ts");

suite("extensions", () => {
  test(
    "a window that is only added to the list has a key, and stands alone",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openLoop(cleanUp, [], withSamples);
      const page = await open("/next");
      const person = await personAt(page);
      await person.press("Sample");
      await person.sees("Comments: 0");
      await person.seesNoKey("Sort");
      const help = await person.look((root) => {
        const key = root.querySelector<HTMLElement>('[aria-label="Sample"]');
        return key?.ariaDescription ?? key?.title;
      });
      assert.equal(help, "A window that only a test adds");

      await person.press("Other window");
      await person.seesNoLonger("Comments: 0");
      await person.sees("Theme");
      assert.equal(await person.focused(), "Settings");
      await page.keyboard.press("Escape");
      await person.goToKey("Whole page");

      await person.press("Sample");
      await person.sees("Opened: 2");
      await page.keyboard.press("Escape");
      assert.equal(await person.focused(), "Sample");
      await person.goToKey("Whole page");
    },
  );

  test("a tool that is only added to the list has a key, draws and marks", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp, [], withSamples);
    const page = await open("/next");
    const person = await personAt(page);
    const help = await person.look(
      (root) =>
        [...root.querySelectorAll("button")].find(
          ({ textContent }) => textContent === "Sample tool",
        )?.title,
    );
    assert.equal(help, "A tool that only a test adds");
    await person.press("Sample tool");
    await person.mayMark();
    await byMouse(
      page,
      [
        { x: 200, y: 200 },
        { x: 260, y: 240 },
      ],
      nowhere,
    );
    await person.sees("Add");
    await person.sees("A part of");
  });

  test("what a slow press opens stays open, also with motion", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp, [], withSamples);
    const page = await open("/next");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const person = await personAt(page);
    const keysThatAreOn = (): Promise<readonly string[]> =>
      person.look((root) =>
        [...root.querySelectorAll<HTMLElement>('[aria-pressed="true"]')].map(
          (key) => key.ariaLabel ?? key.textContent,
        ),
      );
    for (const name of ["Sample", "Settings", "Sample tool"]) {
      const { x, y, width, height } = await placeOfKey(person, name);
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.waitForTimeout(150);
      await page.mouse.up();
      await page.waitForTimeout(200);
      assert.ok((await keysThatAreOn()).includes(name), name);
    }
  });
});
