import assert from "node:assert/strict";

import type { Person } from "#node/fixtures/person.ts";
import type { Journey } from "#node/journey.ts";

const iconIn = (person: Person): Promise<{ name: string | undefined; isMoving: boolean }> =>
  person.look((root) => {
    const icon = [...root.querySelectorAll(".presence svg")].find((one) => one.checkVisibility());
    return {
      name: [...(icon?.classList ?? [])].find((one) => one.startsWith("icon-")),
      isMoving: icon?.getAnimations().some(({ playState }) => playState === "running") ?? false,
    };
  });

export const presenceJourney: Journey = {
  name: "the person sees what the agent does, and when it was last active",
  isSameEverywhere: true,
  async go({ page, person, run }) {
    await person.sees("No agent is listening\nLast active just now");
    const older = run(["listen"]);
    await person.sees("Agent is listening");
    assert.deepEqual(await iconIn(person), { name: "icon-listens", isMoving: false });
    const newer = run(["listen", "--for", "1"]);
    assert.match((await older).answer.note, /taken over/);
    await newer;
    await person.sees("No agent is listening");
    assert.deepEqual(await person.hears(), [], "nobody is told of each round");

    await person.press("Say what you want");
    await person.write("It is too slow");
    await page.keyboard.press("Control+Enter");
    await person.sees("Not read yet");
    const { batches } = (await run(["listen"])).answer;
    const { answer: read } = await run(["ack", batches[0].id]);
    assert.match(read.note, /say each step/);
    assert.match(read.next, / answer c1 in-progress /);
    await person.sees("Agent has read it");
    assert.equal((await iconIn(person)).name, "icon-read");
    assert.deepEqual(await person.hears(), ["Agent has read it"]);

    const { answer: begun } = await run(["answer", "c1", "in-progress", "Reading the styles"]);
    assert.match(begun.next, / answer c1 done /, "listening now would leave the work undone");
    await person.sees("Agent is working\n1 · Reading the styles");
    assert.deepEqual(await iconIn(person), { name: "icon-works", isMoving: true });
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.deepEqual(await iconIn(person), { name: "icon-works", isMoving: false });
    const { answer: running } = await run(["working", "Running all tests"]);
    assert.match(running.next, / answer c1 done /);
    await person.sees("Agent is working\nRunning all tests");
    assert.deepEqual(
      await person.hears(),
      ["Agent is working. 1 · Reading the styles"],
      "only that the work began is said aloud",
    );

    assert.match((await run(["answer", "c1", "done"])).answer.next, / listen /);
    await person.sees("No agent is listening");
    assert.deepEqual(await person.hears(), ["Answer to comment 1: Done"]);
  },
};
