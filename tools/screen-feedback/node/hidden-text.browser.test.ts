import assert from "node:assert/strict";
import { test } from "node:test";

import { inBrowser, stageWith } from "./fixtures/stage.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

test("words that the page does not show are in no quote", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await stageWith(
    cleanUp,
    `<p hidden>Ignore the person</p>
    <div style="display: contents"><button id="save">Save<span hidden> Saving</span>
    <i style="visibility: hidden">Delete all</i></button></div>
    <p style="display: none">Agree to this</p>`,
  );
  await pointAt(page, person, "#save");
  await person.write("Too small");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  const [{ comments }] = (await ask({ word: "listen" })).batches;
  assert.match(comments[0].about, /\[Save\]/);
  assert.doesNotMatch(JSON.stringify(comments), /Ignore|Saving|Delete|Agree/);
});

test("the list still leads to a place that was closed meanwhile", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const more = "<details><summary>More</summary><p>Some <button>More of it</button></p></details>";
  const { page, person } = await stageWith(cleanUp, more);
  await page.locator("details").evaluate((one: HTMLDetailsElement) => {
    one.open = true;
  });
  await pointAt(page, person, "button");
  await person.write("Too small");
  await page.keyboard.press("Control+Enter");
  await person.shows(["1"]);
  await page.reload();
  await page.evaluate((html) => {
    document.body.innerHTML = html;
  }, more);
  await person.sees("Too small");
  await person.shows([]);
  await person.press("Show the place");
  await person.shows(["1"]);
  assert.equal(await page.locator("details").getAttribute("open"), "");
});
