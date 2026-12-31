import assert from "node:assert/strict";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};

test(
  "a selected passage gets other words, and the agent hears the old and the new",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoop(cleanUp);
    const page = await open("/page");
    const person = await personAt(page);
    await page.evaluate(() => {
      const text = document.querySelector("p")?.firstChild;
      if (text) {
        getSelection()?.setBaseAndExtent(text, 0, text, 13);
      }
    });
    await person.press("Point");
    await person.press("Reword");
    assert.equal(await person.words("New words"), "Three parcels");
    const old = await person.look(async (root) => {
      await new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen)));
      const { x = 0, y = 0 } = root.querySelector(".rewording s")?.getBoundingClientRect() ?? {};
      return { x, y };
    });
    await page.mouse.click(old.x + 5, old.y + 5);
    await page.keyboard.type("Two parcels");
    await page.reload();
    await person.sees("Add");
    assert.equal(await person.words("New words"), "Two parcels");
    await page.keyboard.press("Control+Enter");
    await person.sees("“Three parcels” → “Two parcels”");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    const [{ text, rewordings, about }] = comments;
    assert.deepEqual(
      [text, rewordings, about],
      ["", [{ from: "Three parcels", to: "Two parcels" }], '"[Three parcels]"'],
    );
  },
);

test("a dropped suggestion is gone, and an empty one takes the words away", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await page.keyboard.press("Alt+Shift+KeyF");
  const box = await page.locator("#save").boundingBox();
  assert.ok(box);
  await person.mark(box.x + 5, box.y + 5);
  await person.press("Reword");
  await person.write("Store");
  await person.press("Drop the suggestion");
  await person.seesNoKey("New words");
  await person.press("Reword");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  await person.seesNoKey("New words");
  await person.sees("Without “Save”");
  await person.press("Send all");
  await person.sees("Sent");
  const [{ comments }] = (await ask({ word: "listen" })).batches;
  assert.deepEqual(comments[0].rewordings, [{ from: "Save", to: "" }]);
});

test("a thing that is quoted only in part has no words to replace", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await page.evaluate(() => {
    document.body.innerHTML = `<p>${"One word. ".repeat(40)}</p><p>${"Other word. ".repeat(40)}</p>`;
  });
  await person.press("Point");
  await person.mark(60, 60);
  await person.sees("One word.");
  const offered = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".editor .extras button")]
      .filter((one) => one.checkVisibility())
      .map((one) => one.textContent),
  );
  assert.deepEqual(offered, ["Details"]);
});
