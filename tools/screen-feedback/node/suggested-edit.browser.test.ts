import assert from "node:assert/strict";
import { test } from "node:test";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };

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
    await person.press("Suggest edit");
    assert.equal(await person.words("New words"), "Three parcels");
    await person.click(".suggested-edit s");
    await page.keyboard.type("Two parcels");
    await page.reload();
    await person.sees("Add");
    assert.equal(await person.words("New words"), "Two parcels");
    await page.keyboard.press("Control+Enter");
    await person.sees("“Three parcels” → “Two parcels”");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    const [{ text, suggestedEdits, about }] = comments;
    assert.deepEqual(
      [text, suggestedEdits, about],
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
  await person.press("Suggest edit");
  await person.write("Store");
  await person.press("Remove suggested edit");
  await person.seesNoKey("New words");
  await valueAtLast(person.focused, "Comment");
  await person.press("Suggest edit");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  await person.seesNoKey("New words");
  await person.sees("Without “Save”");
  await person.press("Send all");
  await person.sees("Sent");
  const [{ comments }] = (await ask({ word: "listen" })).batches;
  assert.deepEqual(comments[0].suggestedEdits, [{ from: "Save", to: "" }]);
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
  await person.seesKey("Hide this mark");
  const offered = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".editor .extras button")]
      .filter((one) => one.checkVisibility())
      .map((one) => one.ariaLabel ?? one.textContent),
  );
  assert.deepEqual(offered, ["Technical details that go along", "Copy as text", "Hide this mark"]);
});
