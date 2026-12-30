import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

const secret = "Marzipan";

export const writeJourney: Journey = {
  name: "what is written stays through a reload, and only the person knows it",
  async go({ page, person, place, run }) {
    await person.press("Say what you want");
    await person.write(`${secret} is missing`);
    await person.press("Point");
    const thing = await place.thing(page);
    await person.mark(thing.x, thing.y);
    assert.equal(await person.words("Comment"), `${secret} is missing`);
    await page.keyboard.press("Enter");
    await person.sees("Not sent");

    await page.reload();
    await person.sees(`${secret} is missing`);
    await person.press("1");
    await person.write(" here");
    assert.equal(await person.words("Comment"), `${secret} is missing here`);

    const next = new URL("/next", page.url()).href;
    const answers = [
      await run(["comments"]),
      await run(["comments", "1"]),
      await run(["listen", "--for", "1"]),
      await run(["open", next]),
      await run(["answer", "1", "done"]),
    ];
    assert.deepEqual(
      answers.map(({ exitCode }) => exitCode),
      [0, 1, 0, 1, 1],
    );
    assert.equal(JSON.stringify(answers).includes(secret), false);
    assert.equal(answers[0]?.answer.unsentCount, 1);
  },
};
