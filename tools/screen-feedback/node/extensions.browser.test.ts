import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { onceFrom } from "./fixtures/build-once.ts";
import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";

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
});
