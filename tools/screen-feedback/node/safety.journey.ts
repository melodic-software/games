import assert from "node:assert/strict";

import { forgeSend, heardBy } from "./fixtures/places.ts";
import type { Journey } from "./journey.ts";

export const safetyJourney: Journey = {
  name: "the page hears nothing of what is typed, and can say nothing in the name of the person",
  async go({ page, person, place, run }) {
    const thing = await place.thing(page);
    const before = (await heardBy(page)).length;
    await person.press("Point");
    await person.mark(thing.x, thing.y);
    await person.write("Quietly");
    for (const keys of [
      "Control+A",
      "Control+C",
      "End",
      "Control+V",
      "Shift+Enter",
      "Tab",
      "Tab",
    ]) {
      await page.keyboard.press(keys);
    }
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await forgeSend(page);
    await page.keyboard.down("Enter");
    await person.seesNoLonger("Add");
    await page.waitForFunction(() => document.activeElement === document.body);
    await page.keyboard.up("Enter");
    await person.sees("Not sent");
    await person.press("1");
    await person.press("Close");
    await person.sees("QuietlyQuietly");
    assert.deepEqual((await heardBy(page)).slice(before), place.heardOfMark);

    const found = await place.document(page).evaluate(() => {
      const hosts = [...document.querySelectorAll("[data-screen-feedback]")];
      const events = ["click", "pointerdown", "keydown", "input"].map((type) =>
        hosts.map((host) => host.dispatchEvent(new Event(type, { bubbles: true, composed: true }))),
      );
      const names = Object.getOwnPropertyNames(globalThis);
      const calls = names.filter((name) => /^f[0-9a-f]{32}$/.test(name));
      const handOver = Reflect.get(globalThis, "screenFeedback");
      return {
        hosts: hosts.length,
        events: events.length,
        roots: hosts.filter((host) => host.shadowRoot).length,
        calls: calls.length,
        handOver: Object.keys(handOver ?? {}).join(),
      };
    });
    assert.deepEqual(found, { hosts: 1, events: 4, roots: 0, calls: 0, handOver: "hold" });
    const { answer } = await run(["comments"]);
    assert.deepEqual([answer.unsentCount, answer.comments], [1, []]);
  },
};
