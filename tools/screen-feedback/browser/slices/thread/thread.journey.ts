import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

// Why: this is the whole loop, from the first mark to the last answer, so it is shown in every place.
export const threadJourney: Journey = {
  name: "what the agent answers is on the page at once, a question gets a reply, and what is finished stays so",
  async go({ page, person, place, run }) {
    const heard = run(["listen"]);
    await person.sees("Agent is listening");
    const thing = await place.thing(page);
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("This is wrong");
    await page.keyboard.press("Control+Enter");
    const { answer: said } = await heard;
    await run(["ack", said.batches[0].id]);

    assert.match(said.ask, /question/);
    await run(["answer", "c1", "question", "What did you expect?"]);
    await person.sees("What did you expect?");
    await person.press("1");
    await person.sees("Question");
    await person.write("A round one");
    await page.keyboard.press("Control+Enter");
    const { answer: replied } = await run(["listen"]);
    const [{ number, words, reply, about }] = replied.batches[0].comments;
    assert.deepEqual([number, words, reply], [1, "This is wrong", "A round one"]);
    assert.match(about, place.about);
    const early = await run(["answer", "c1", "done"]);
    assert.equal(early.exitCode, 1, "the reply was not read yet");
    assert.match(early.answer.next, / listen /);

    await run(["ack", replied.batches[0].id]);
    await run(["answer", "c1", "done", "It is round now"]);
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
