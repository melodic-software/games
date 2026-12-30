import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const presenceJourney: Journey = {
  name: "the person sees what the agent does, and when it last gave a sign",
  isSameEverywhere: true,
  async go({ page, person, run }) {
    await person.sees("No agent yet");
    const older = run(["listen"]);
    await person.sees("Agent listens");
    const newer = run(["listen", "--for", "1"]);
    assert.match((await older).answer.note, /taken over/);
    await newer;
    await person.sees("No agent listens");
    await person.sees("Last sign: just now");

    await person.press("Say what you want");
    await person.write("It is too slow");
    await page.keyboard.press("Control+Enter");
    await person.sees("Not read yet");
    const { batches } = (await run(["listen"])).answer;
    const { answer: read } = await run(["ack", batches[0].id]);
    assert.match(read.note, /say each step/);
    assert.match(read.next, / answer c1 working /);
    await person.sees("Agent has read it");

    const { answer: begun } = await run(["answer", "c1", "working", "Reading the styles"]);
    assert.match(begun.next, / answer c1 done /, "listening now would leave the work undone");
    await person.sees("Agent works");
    await person.sees("1 · Reading the styles");
    const { answer: running } = await run(["working", "Running all tests"]);
    assert.match(running.next, / answer c1 done /);
    await person.sees("Running all tests");
    assert.deepEqual(
      await person.hears(),
      ["Agent works. Running all tests"],
      "a change is said once",
    );

    assert.match((await run(["answer", "c1", "done"])).answer.next, / listen /);
    await person.sees("No agent listens");
  },
};
