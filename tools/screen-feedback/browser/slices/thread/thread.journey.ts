import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const threadJourney: Journey = {
  name: "what the agent answers is on the page at once, a question gets a reply, and what is finished stays so",
  async go({ page, person, place, run }) {
    const heard = run(["listen"]);
    await person.sees("Agent listens");
    const thing = await place.thing(page);
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("This is wrong");
    await page.keyboard.press("Control+Enter");
    const { answer: said } = await heard;
    await run(["ack", said.batches[0].id]);

    assert.match(said.ask, /question/);
    await run(["answer", "1", "question", "What did you expect?"]);
    await person.sees("What did you expect?");
    await person.press("1");
    await person.sees("Question");
    await person.write("A round one");
    await page.keyboard.press("Control+Enter");
    const { answer: replied } = await run(["listen"]);
    assert.deepEqual(replied.batches[0].comments, [{ number: 1, reply: "A round one" }]);
    assert.equal((await run(["answer", "1", "done"])).exitCode, 1, "the reply was not read yet");

    await run(["ack", replied.batches[0].id]);
    await run(["answer", "1", "done", "It is round now"]);
    await person.sees("It is round now");
    await person.press("1");
    await person.sees("Add");
    await page.keyboard.press("Escape");
    await person.seesNoLonger("Add");
    const { answer: last } = await run(["comments"]);
    assert.equal(last.comments[0].status, "done");
    assert.equal(last.unsentCount, 0);
  },
};
