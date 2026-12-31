import type { Journey } from "#node/journey.ts";

export const marksJourney: Journey = {
  name: "all marks hide with one key, a new comment shows them again, and finished ones stay away",
  isSameEverywhere: true,
  async go({ page, person, place, run }) {
    const [thing, other] = [await place.thing(page), await place.other(page)];
    async function send(at: { x: number; y: number }, words: string): Promise<void> {
      await person.press("Point");
      await person.mark(at.x, at.y);
      await person.write(words);
      await page.keyboard.press("Control+Enter");
      await person.seesNoLonger("Add");
      const { answer } = await run(["listen"]);
      await run(["ack", answer.batches[0].id]);
    }
    await send(thing, "Too small");
    await run(["reply", "c1", "done"]);
    await send(other, "Too dark");
    await person.shows(["2"]);

    await person.press("Hide marks");
    await person.shows([]);
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.shows([]);
    await person.write("Still too small");
    await person.shows(["2", "3"]);

    await run(["set", "marks", "all"]);
    await person.shows(["1", "2", "3"]);
    await person.press("Hide marks");
    await person.shows(["3"]);
    await person.press("Show marks");
    await person.shows(["1", "2", "3"]);
  },
};
