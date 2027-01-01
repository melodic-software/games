import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const arrowJourney: Journey = {
  name: "an arrow leads from one thing to another",
  async go({ page, person, place, run }) {
    const [other, thing] = [await place.other(page), await place.thing(page)];
    await run(["set", "windows.conversation.position", "mark"]);
    await person.press("Arrow");
    await person.mayMark();
    await page.mouse.move(other.x, other.y);
    await page.mouse.down();
    await page.mouse.move(thing.x, thing.y);
    await page.mouse.up();
    await person.sees("Add");
    await person.isAt("Comment", thing, 40);
    await person.write("This belongs there");
    await page.keyboard.press("Control+Enter");
    const [{ comments }] = (await run(["listen"])).answer.batches;
    const [{ about, target, arrowsFrom }] = comments;
    assert.match(about, /^an arrow from .+ to .+/);
    assert.equal(arrowsFrom[0]["sf:target"], target[0].id);
    assert.deepEqual(arrowsFrom[0].scope, target[0].scope);
  },
};
