import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const sendJourney: Journey = {
  name: "all that is not sent goes in one batch, and comes again until it is acknowledged",
  isSameEverywhere: true,
  async go({ page, person, place, run }) {
    const [thing, other] = [await place.thing(page), await place.other(page)];
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("Too small");
    await person.press("Point");
    await person.mark(other.x, other.y);
    await person.isEmpty("Comment");
    await person.write("Too dark");
    await person.press("Send all");
    await person.seesNoKey("Send all");

    const first = await run(["listen"]);
    const again = await run(["listen"]);
    assert.deepEqual(again.answer.batches, first.answer.batches);
    const [{ id, comments }] = first.answer.batches;
    assert.deepEqual(
      comments.map((one: { number: number; text: string }) => [one.number, one.text]),
      [
        [1, "Too small"],
        [2, "Too dark"],
      ],
    );
    assert.match(comments[0].about, place.about);
    assert.equal(comments[0].page, page.url());

    await run(["ack", id]);
    assert.deepEqual((await run(["listen", "--timeout", "1"])).answer.waiting, true);
    const { answer } = await run(["open", page.url()]);
    assert.deepEqual(
      answer.unfinished.map((one: { number: number; text: string }) => [one.number, one.text]),
      [
        [1, "Too small"],
        [2, "Too dark"],
      ],
    );

    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("Still too small");
    await page.keyboard.press("Control+Enter");
    const { answer: later } = await run(["listen"]);
    assert.equal(later.batches[0].comments[0].number, 3);
  },
};
