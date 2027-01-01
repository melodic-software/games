import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { type Person, personAt } from "#node/fixtures/person.ts";
import { heardBy } from "#node/fixtures/places.ts";
import { valueAtLast } from "#node/fixtures/value-at-last.ts";
import type { Journey } from "#node/journey.ts";
import example from "#schemas/examples/feedback-settings.example.json" with { type: "json" };

async function grows(person: Person, from: number, factor: number): Promise<void> {
  const wanted = (from * factor).toFixed(1);
  const read = async (): Promise<string> => (await person.textSize()).toFixed(1);
  assert.equal(await valueAtLast(read, wanted), wanted);
}

async function keeps(path: string, wanted: object): Promise<void> {
  const read = async (): Promise<object> => JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(await valueAtLast(read, wanted), wanted);
}

export const settingsJourney: Journey = {
  name: "what is set in the menu, by the agent or in a file shows in every window at once",
  async go({ page, person, place, run, personFile }) {
    const popup = page.context().waitForEvent("page");
    await page.evaluate(() => void window.open(location.href));
    const second = await popup;
    await second.waitForSelector("[data-screen-feedback]");
    const other = await personAt(second);
    await other.sees("Offline");
    await page.bringToFront();
    const normal = await person.textSize();
    await person.press("Whole page");
    await person.write("Half");
    await person.seesKey("Send all");
    await person.press("Settings");
    await person.press("Themes");
    await person.pressByKeyboard("Customize theme");
    await person.sees("Text size");
    await page.mouse.click(5, 5);
    await page.evaluate(
      () => new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen))),
    );
    const before = await heardBy(page);

    const { answer } = await run(["set", "textSize", "150"]);
    assert.deepEqual([answer.settings.textSize.now, answer.settings.textSize.from], [150, "user"]);
    await Promise.all([person, other].map((one) => grows(one, normal, 1.5)));
    mkdirSync(dirname(personFile), { recursive: true });
    writeFileSync(personFile, JSON.stringify(example));
    await Promise.all([person, other].map((one) => grows(one, normal, 0.8)));
    assert.deepEqual(await heardBy(page), before);

    await person.pressByKeyboard("Light or dark");
    await person.pressByKeyboard("Light");
    await person.pressByKeyboard("Put Text size back");
    await Promise.all([person, other].map((one) => grows(one, normal, 1)));
    const { textSize: _back, ...others } = example;
    await keeps(personFile, { ...others, colorScheme: "light" });
    await person.pressByKeyboard("Reset theme");
    await person.sees("Neutral: built-in");
    const { enter, shortcut, screenshots } = example;
    await keeps(personFile, { enter, shortcut, screenshots });
    await person.pressByKeyboard("Settings");
    await person.pressByKeyboard("Settings");
    await person.pressByKeyboard("Adds");
    await person.pressByKeyboard("Off");
    await keeps(personFile, { enter: "add", shortcut, screenshots, singleKeyShortcuts: false });
    await person.press("Reset all");
    await keeps(personFile, {});
    assert.match(await person.focused(), /^Settings/);
    assert.equal(existsSync(join(dirname(personFile), "themes")), false);
    await page.keyboard.press("Escape");
    assert.equal(await person.words("Comment"), "Half");
    assert.deepEqual(await heardBy(page), before);

    writeFileSync(personFile, JSON.stringify({ enter, shortcut, textSize: 110 }));
    await grows(person, normal, 1.1);
    const thing = await place.thing(page);
    await page.keyboard.press("Alt+Shift+KeyF");
    await person.isOff("Point");
    await page.keyboard.press("Alt+Shift+KeyK");
    await person.mark(thing.x, thing.y);
    await person.write(" as big");
    await page.keyboard.press("Enter");
    await person.seesNoLonger("Add");
    await person.isOff("Point");
    const [{ comments }] = (await run(["listen", "--timeout", "5"])).answer.batches;
    assert.equal(comments[0].text, "Half as big");
  },
};
