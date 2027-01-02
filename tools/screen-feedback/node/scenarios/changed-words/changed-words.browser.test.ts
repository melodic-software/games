import assert from "node:assert/strict";
import { test } from "node:test";

import { middle } from "../../fixtures/stage.ts";
import { commentAt, inBrowser, openScenario, valueAtLast } from "../scenarios.ts";

const gate = "The border follows the river to the north gate.";
const settlers = "Each player starts with four settlers.";
const end = "The last round ends at midnight.";
const preview = (...words: readonly string[]): string =>
  words.map((text, index) => `<h2>Section ${index + 1}</h2><p>${text}</p>`).join("");

test("after the words of a page changed, a mark is right or says so", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await openScenario(cleanUp, "/next");
  const show = (...words: readonly string[]): Promise<void> =>
    page.evaluate(
      (html) => {
        document.body.innerHTML = html;
      },
      preview(...words),
    );
  const placeNow = async (): Promise<string | undefined> =>
    (await ask({ word: "comments", comment: "c1" })).comment.place;
  await show(gate, settlers, end);
  await commentAt({ page, person }, await middle(page, "p >> nth=0"), "Which gate?");

  await show(settlers, end, gate);
  await person.shows(["1"]);
  const { y } = await middle(page, "p >> nth=2");
  const pin = await person.pinAt("1");
  assert.ok(Math.abs(pin.y - y) < 40, "the mark went along with its words");
  assert.equal(await placeNow(), undefined);

  for (const changed of [
    [gate.replace("north", "south"), settlers, end],
    ["Walls stand where players put them.", settlers, end],
    [settlers, end],
  ]) {
    await show(...changed);
    await person.sees("Its place is gone");
    await valueAtLast(async () => (await placeNow())?.startsWith("Its place is gone"), true);
    await show(gate, settlers, end);
    await person.seesNoLonger("Its place is gone");
  }
  await show(gate, gate, end);
  await person.sees("Its place is not sure");
  const { batches } = await ask({ word: "listen" });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].comments.length, 1);
});
