import assert from "node:assert/strict";
import { join } from "node:path";

import { pressInSettings } from "#node/fixtures/stage.ts";
import type { Journey } from "#node/journey.ts";

export const historyJourney: Journey = {
  name: "the history is cleared when the person has seen what goes with it, and an export brings it back",
  isSameEverywhere: true,
  async go({ page, person, place, run, personFile }) {
    const thing = await place.thing(page);
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("Too narrow");
    await page.keyboard.press("Control+Enter");
    const { answer: heard } = await run(["listen"]);
    await run(["ack", heard.batches[0].id]);
    await run(["reply", "c1", "question", "How big?"]);
    await person.sees("How big?");
    const { answer: before } = await run(["comments"]);
    const copy = join(personFile, "..", "..", "copy");
    assert.equal((await run(["export", "--output", copy])).exitCode, 0);

    await person.press("1");
    await person.write("Twice");
    await page.keyboard.press("Escape");
    const other = await place.other(page);
    await person.press("Point");
    await person.mark(other.x, other.y);
    await person.write("Too dark");
    await page.keyboard.press("Escape");
    const refused = await run(["clear"]);
    assert.equal(refused.exitCode, 1);
    assert.match(refused.answer.refused, / c1\./);

    await pressInSettings(person, "Clear history");
    await person.sees("comment 1.");
    await person.press("Delete");
    await person.seesNoLonger("Too narrow");
    await person.sees("Too dark");
    const { answer: cleared } = await run(["comments"]);
    assert.deepEqual([cleared.comments, cleared.unsentCount], [[], 1]);

    await person.press("Show marks");
    await person.shows([]);
    await person.isOff("Show marks");
    assert.equal((await run(["import", copy])).answer.added, before.comments.length + 2);
    await person.sees("How big?");
    await person.shows([]);
    await person.isOff("Show marks");
    const { answer: restored } = await run(["comments"]);
    assert.deepEqual(restored.comments, before.comments);
    assert.equal((await run(["import", copy])).answer.added, 0);
    assert.equal((await run(["listen", "--timeout", "1"])).answer.waiting, true);
  },
};
