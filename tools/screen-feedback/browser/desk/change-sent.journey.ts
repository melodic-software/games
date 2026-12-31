import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const changeSentJourney: Journey = {
  name: "what was sent can be changed, and one reply withdrawn without the rest",
  isSameEverywhere: true,
  async go({ page, person, place, run }) {
    const heard = async () => {
      const { answer } = await run(["listen"]);
      const [{ id, comments }] = answer.batches;
      await run(["ack", id]);
      return comments;
    };
    const thing = await place.thing(page);
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("Too small");
    await page.keyboard.press("Control+Enter");
    await heard();
    await run(["answer", "c1", "question", "How big?"]);
    await person.sees("How big?");

    await person.press("1");
    await person.write("Twice");
    await page.keyboard.press("Control+Enter");
    await heard();
    await person.press("1");
    await person.sees("Twice");
    await person.press('Withdraw "Twice"');
    await person.seesNoLonger("Twice");
    const [reply] = await heard();
    assert.deepEqual([reply.comment, reply.reply, reply.withdrawn], ["c1", "Twice", true]);
    const { answer: open } = await run(["comments"]);
    assert.equal(open.comments[0].status, "question");

    await person.press("Change");
    assert.equal(await person.words("Comment"), "Too small");
    await person.write(" on a phone");
    await page.keyboard.press("Control+Enter");
    const [changed] = await heard();
    assert.deepEqual([changed.comment, changed.words], ["c1", "Too small on a phone"]);

    await person.press("1");
    await person.press("Change");
    await page.keyboard.press("Escape");
    await person.seesNoLonger("Add");
    assert.equal((await run(["comments"])).answer.unsentCount, 0, "nothing was changed");

    await person.press("1");
    await person.press("Withdraw");
    await person.press("Done1");
    await person.sees("Withdrawn");
    const [gone] = await heard();
    assert.deepEqual([gone.comment, gone.withdrawn], ["c1", true]);
    assert.equal((await run(["answer", "c1", "done"])).exitCode, 1);
  },
};
