import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { onceFrom } from "./fixtures/build-once.ts";
import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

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
      await person.seesNoKey("About the whole page");
      const help = await person.look(
        (root) => root.querySelector<HTMLElement>('[aria-label="Sample"]')?.title,
      );
      assert.equal(help, "A window that only a test adds");

      await person.press("Other window");
      await person.seesNoLonger("Comments: 0");
      await person.sees("Theme");
      assert.equal(await person.focused(), "Settings");
      await page.keyboard.press("Escape");
      await person.goToKey("About the whole page");

      await person.press("Sample");
      await person.sees("Opened: 2");
      await page.keyboard.press("Escape");
      assert.equal(await person.focused(), "Sample");
      await person.goToKey("About the whole page");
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
      await person.pressSlowly(name);
      assert.ok((await keysThatAreOn()).includes(name), name);
    }
  });
});
