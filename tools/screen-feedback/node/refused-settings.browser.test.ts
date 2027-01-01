import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

const troubleIn = (person: Person, place = ".desk"): Promise<string> =>
  person.look((root, wanted) => {
    const said = root.querySelector(`${wanted} > .trouble`);
    return said?.checkVisibility() ? said.textContent : "";
  }, place);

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

test("a full disk asks for another try, in the panel and in the settings", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const person = await personAt(await open("/page"));
  const areMarksKept = async (): Promise<unknown> =>
    JSON.parse(readFileSync(personFile, "utf8")).marks;
  await person.press("Show marks");
  assert.equal(await valueAtLast(areMarksKept, false), false);

  const folder = dirname(personFile);
  const why = "Not saved. Try again.";
  cleanUp.defer(() => chmodSync(folder, 0o755));
  chmodSync(folder, 0o555);
  await person.press("Show marks");
  assert.equal(await valueAtLast(() => troubleIn(person), why), why);
  await person.press("Settings");
  await person.press("Reset all");
  const inSettings = (): Promise<string> => troubleIn(person, ".settings-foot");
  assert.equal(await valueAtLast(inSettings, why), why);
  assert.equal(await areMarksKept(), false);

  chmodSync(folder, 0o755);
  await person.press("Reset all");
  assert.equal(await valueAtLast(areMarksKept, undefined), undefined);
  assert.equal(await valueAtLast(inSettings, ""), "");
});
