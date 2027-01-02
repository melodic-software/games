import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const versionJourney: Journey = {
  name: "a new version of the page is loaded when the person is ready, and what they write comes back",
  isSameEverywhere: true,
  async go({ page, person, place, run }) {
    const isSamePage = (): Promise<boolean> => page.evaluate(() => Reflect.has(window, "stays"));
    const notice = "A new version";
    const mark = (): Promise<unknown> => page.evaluate(() => Reflect.set(window, "stays", true));
    await mark();
    const thing = await place.thing(page);
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("Too small");
    await person.seesNoKey("Reload");
    await run(["reload"]);
    await person.sees(notice);
    assert.ok((await person.hears()).some((words) => words.startsWith(notice)));
    await person.write(" on a phone");
    const loaded = page.waitForEvent("load");
    await person.press("Reload");
    await loaded;
    assert.equal(await isSamePage(), false);
    await person.sees("Add");
    assert.equal(await person.words("Comment"), "Too small on a phone");
    await person.seesNoLonger(notice);

    await mark();
    await run(["set", "reload", "auto"]);
    await run(["reload"]);
    await person.sees(notice);
    await person.write(", and dark");
    assert.equal(await isSamePage(), true, "it waits while something is written");
    const again = page.waitForEvent("load");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await again;
    await person.sees("Too small on a phone, and dark");
    await person.seesNoLonger(notice);
    assert.equal((await run(["comments"])).answer.draftCount, 1);
  },
};
