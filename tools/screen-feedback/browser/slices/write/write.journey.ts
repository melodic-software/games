import assert from "node:assert/strict";

import { heardBy } from "#node/fixtures/places.ts";
import type { Journey } from "#node/journey.ts";

const secret = "Marzipan";

export const writeJourney: Journey = {
  name: "what is written stays through a reload, and only the person knows it",
  async go({ page, person, place, run }) {
    await person.press("Say what you want");
    await person.write(secret);
    await page.reload();
    await person.sees("Not sent");
    await page.keyboard.insertText(" is missing");
    assert.equal(await person.words("About the whole page"), `${secret} is missing`);

    await page.keyboard.press("Alt+Shift+KeyF");
    const thing = await place.thing(page);
    await person.mark(thing.x, thing.y);
    assert.equal(await person.words("Comment"), `${secret} is missing`);
    await page.reload();
    await person.sees("Add");
    await person.write(" here");
    assert.equal(await person.words("Comment"), `${secret} is missing here`);
    const heard = (await heardBy(page)).filter((one) => /^(?:key|input|beforeinput)/.test(one));
    assert.deepEqual(heard, [], "the page heard what was meant for the tool");

    const next = new URL("/next", page.url()).href;
    const answers = [
      await run(["comments"]),
      await run(["comments", "c1"]),
      await run(["listen", "--timeout", "1"]),
      await run(["open", next]),
      await run(["reply", "c1", "done"]),
    ];
    assert.deepEqual(
      answers.map(({ exitCode }) => exitCode),
      [0, 1, 0, 1, 1],
    );
    assert.equal(JSON.stringify(answers).includes(secret), false);
    assert.equal(answers[0]?.answer.unsentCount, 1);
  },
};
