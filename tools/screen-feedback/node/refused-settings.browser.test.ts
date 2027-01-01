import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

const troubleIn = (person: Person): Promise<string> =>
  person.look((root) => {
    const said = root.querySelector(".desk > .trouble");
    return said?.checkVisibility() ? said.textContent : "";
  });

test("a key that cannot be kept says why, until a change is kept again", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await pointAt(page, person, "#save");
  await person.write("Too small");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  const good = readFileSync(personFile, "utf8");
  const why = `Not changed. ${personFile} is not an object in JSON. Correct it first.`;
  for (const name of ["Collapse", "Show marks"]) {
    writeFileSync(personFile, "{");
    await person.press(name);
    assert.equal(await valueAtLast(() => troubleIn(person), why), why);
    await person.seesKey("Collapse");
    writeFileSync(personFile, good);
    await person.press("Show marks");
    assert.equal(await valueAtLast(() => troubleIn(person), ""), "");
  }
});
