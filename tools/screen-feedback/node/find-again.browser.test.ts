import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { places } from "./fixtures/places.ts";
import { comment, inBrowser, useTool } from "./fixtures/stage.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const darkPage = "#121212";

suite("find", { concurrency: 2 }, () => {
  test(
    "a headless page brings back the view of a comment, and the window of the person stays",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask, folder, browser } = await openLoop(cleanUp);
      const page = await open("/order");
      await page.setViewportSize({ width: 390, height: 700 });
      await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
      await page.context().addCookies([{ name: "name", value: "Ann", url: page.url() }]);
      await page.evaluate(() => localStorage.setItem("part", "Bolt"));
      await page.reload();
      await page.locator("#line").evaluate((line) => line.scrollIntoView());
      const person = await personAt(page);
      await comment(page, person, "#line");
      await person.press("Send all");
      await person.seesNoKey("Send all");
      const stateNow = async () => ({
        comment: await ask({ word: "comments", comment: "c1" }),
        page: await page.evaluate(() => [location.href, scrollY, innerWidth]),
        pages: page.context().pages().length,
      });
      const before = await stateNow();

      const screenshot = join(folder, "again.png");
      const found = await ask({ word: "find", comment: "c1", screenshot });
      assert.deepEqual(found.restored.viewport, { width: 390, height: 700, pixelRatio: 1 });
      assert.deepEqual(
        [found.restored.colorScheme, found.restored.reducedMotion, found.restored.signIn],
        ["dark", true, ["cookies", "storage"]],
      );
      const [{ state, things }] = found.places;
      assert.deepEqual([state, things[0].was], ["shown", '#line, "[name=Ann wants Bolt]"']);
      assert.equal(things[0].now[0].value, "#line");
      const notRestored = found.notRestored.join(" ");
      assert.match(notRestored, /State of the application.* Forced colors/);
      assert.doesNotMatch(notRestored, /reduced motion/);
      const seen = await seePicture(browser, found.screenshot);
      assert.deepEqual([seen.width, seen.height], [390, 700]);
      assert.ok(seen.count(darkPage) > (390 * 700) / 2, "the page is dark");
      assert.deepEqual(await stateNow(), before);

      await page.evaluate(() => localStorage.removeItem("part"));
      const gone = await ask({ word: "find", comment: "c1" });
      assert.deepEqual(
        [gone.places[0].state, gone.places[0].things[0].now, gone.screenshot],
        ["gone", null, undefined],
      );
      assert.deepEqual(await stateNow(), before);
      await assert.rejects(ask({ word: "find", comment: "c2" }), /No comment c2 was sent/);
    },
  );

  test(
    "a loop that ends leaves its settings to a browser that still starts",
    inBrowser,
    async () => {
      const cleanUp = new AsyncDisposableStack();
      const { personFile } = await openLoop(cleanUp);
      await cleanUp.disposeAsync();
      assert.ok(existsSync(personFile));
    },
  );

  test("both ends of an arrow are looked for, in a frame as well", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoop(cleanUp);
    const [, inFrame] = places;
    assert.ok(inFrame);
    const page = await open(inFrame.path);
    await inFrame.document(page).locator("#save").waitFor();
    const person = await personAt(page);
    await useTool(page, person, "Arrow");
    await person.mayMark();
    await byMouse(page, [await inFrame.other(page), await inFrame.thing(page)], nowhere);
    await person.sees("Add");
    await person.write("Here");
    await page.keyboard.press("Enter");
    await person.press("Send all");
    await person.seesNoKey("Send all");
    const [{ state, from, things }] = (await ask({ word: "find", comment: "c1" })).places;
    assert.equal(state, "shown");
    assert.match(from[0].now[0].value, /h1$/);
    assert.equal(things[0].now[0].value, "#save");
  });
});
