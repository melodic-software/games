import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const penJourney: Journey = {
  name: "a line around a thing is about that thing, and stays on the page",
  async go({ page, person, place, run }) {
    const { x, y } = await place.thing(page);
    await person.press("Pen");
    await person.mayMark();
    await page.mouse.move(x - 60, y);
    await page.mouse.down();
    for (const [across, down] of [
      [0, -30],
      [60, 0],
      [0, 30],
      [-60, 0],
    ] as const) {
      await page.mouse.move(x + across, y + down, { steps: 4 });
    }
    await page.mouse.up();
    await person.sees("Add");
    await person.write("Move this");
    await page.keyboard.press("Control+Enter");
    const [{ id, comments }] = (await run(["listen"])).answer.batches;
    assert.match(comments[0].about, /^a drawing (?:around #save|in #game)/);
    await person.seesNoLonger("Add");

    for (const leave of [() => person.press("Add"), () => page.keyboard.press("Escape")]) {
      await person.press("Pen");
      await person.mayMark();
      await page.mouse.move(x - 60, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 30, { steps: 4 });
      await page.mouse.up();
      await person.sees("Add");
      await leave();
      await person.seesNoLonger("Add");
    }
    await run(["ack", id]);
    await person.press("Send all");
    const { answer } = await run(["listen"]);
    assert.equal(answer.batches[0].comments.length, 1, "only the drawing that was added");
  },
};
