import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

const gap = 40;

export const pointJourney: Journey = {
  name: "a mark opens the editor beside it, and the world waits",
  async go({ page, person, place, run }) {
    await page.keyboard.press("Alt+Shift+KeyF");
    const other = await place.other(page);
    const thing = await place.thing(page);
    await person.mark(other.x, other.y);
    await person.mark(thing.x, thing.y);
    await person.isAt("Comment", thing, gap);
    assert.equal(await person.look((root) => root.querySelectorAll(".editor").length), 1);
    assert.equal(await isHeld(), true);

    await page.keyboard.press("Escape");
    await person.seesNoLonger("Add");
    assert.equal(await isHeld(), true, "the tool is still active");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await person.sees("Add");
    await page.keyboard.press("Escape");
    await person.seesNoLonger("Add");

    await person.mark(other.x, other.y);
    await person.mark(thing.x, thing.y);
    await person.sees("and 1 more");
    await person.isAt("Comment", thing, gap);
    await person.write("Only this");
    await page.keyboard.press("Control+Enter");
    const [{ comments }] = (await run(["listen"])).answer.batches;
    assert.equal(comments[0].target.length, 2, "the second click drops nothing");
    assert.match(comments[0].about.split("; ").at(-1), place.about);
    await person.seesNoLonger("Add");

    await person.mark(other.x, other.y);
    await person.press("Add");
    await person.seesNoLonger("Add");
    assert.equal((await run(["comments"])).answer.unsentCount, 1, "it was asked for");
    await page.keyboard.press("Escape");
    await person.isOff("Point");
    assert.equal(await isHeld(), false);

    async function isHeld(): Promise<boolean> {
      return place.document(page).evaluate(() => Reflect.get(globalThis, "world").isHeld);
    }
  },
};
