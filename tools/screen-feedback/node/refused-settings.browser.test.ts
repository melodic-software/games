import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser, pressInSettings } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

const troubleIn = (person: Person, place = ".desk"): Promise<string> =>
  person.look((root, wanted) => {
    const said = root.querySelector(`${wanted} > .trouble`);
    return said?.checkVisibility() ? said.textContent : "";
  }, place);

async function addComment(page: Page, person: Person): Promise<void> {
  await pointAt(page, person, "#save");
  await person.write("Too small");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
}

test("a key that cannot be kept says why, until a change is kept again", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await addComment(page, person);
  const good = readFileSync(personFile, "utf8");
  const reason = `${personFile} is not an object in JSON. Correct it first.`;
  const says = async (words: string): Promise<void> =>
    assert.equal(await valueAtLast(() => troubleIn(person), words), words);
  for (const [name, words] of [
    ["Show marks", `Not changed. ${reason}`],
    ["Collapse", `Collapsed on this page only. ${reason}`],
    ["Expand", `Expanded on this page only. ${reason}`],
    ["Collapse", `Collapsed on this page only. ${reason}`],
  ] as const) {
    writeFileSync(personFile, "{");
    await person.press(name);
    await says(words);
  }
  await person.seesKey("Expand");
  writeFileSync(personFile, good);
  await person.press("Expand");
  await says("");
  await person.seesKey("Collapse");
});

test(
  "a panel collapsed on this page only is as before when it loads again",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, personFile } = await openLoop(cleanUp);
    const page = await open("/page");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const person = await personAt(page);
    writeFileSync(personFile, "{");
    const states = await person.look((root) => {
      const panel = root.querySelector(".desk.panel");
      const seen: boolean[] = [];
      const note = (): void => void seen.push(panel?.hasAttribute("data-collapsed") ?? false);
      new MutationObserver(note).observe(panel ?? root, { attributeFilter: ["data-collapsed"] });
      Object.assign(globalThis, { seen });
      return panel?.hasAttribute("data-collapsed");
    });
    assert.equal(states, false);
    await person.press("Collapse");
    await person.sees("Collapsed on this page only.");
    await person.seesKey("Expand");
    const seen = await person.look(() => Reflect.get(globalThis, "seen") as boolean[]);
    assert.deepEqual([...new Set(seen)], [true], "it does not spring back in between");
    await page.reload();
    await (await personAt(page)).seesKey("Collapse");
  },
);

test("a theme that cannot be kept says why in the foot, in sight", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/page");
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  await pressInSettings(person, "Themes");
  const folder = dirname(personFile);
  cleanUp.defer(() => chmodSync(folder, 0o755));
  chmodSync(folder, 0o555);
  const inSight = (): Promise<string> =>
    person.look((root) => {
      const said = root.querySelector(".settings:not([hidden]) > .settings-foot > .trouble");
      const { x, y, height } = said?.getBoundingClientRect() ?? new DOMRect();
      return said?.contains(root.elementFromPoint(x + 2, y + height / 2)) ? said.textContent : "";
    });
  const why = "Not saved. Try again.";
  await person.press("Use the theme Dark green");
  assert.equal(await valueAtLast(inSight, why), why);

  chmodSync(folder, 0o755);
  await person.press("Use the theme Dark green");
  assert.equal(await valueAtLast(inSight, ""), "");
  await person.sees("Dark green: built-in");
});

test("a full disk asks for another try, in the panel and in the settings", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await addComment(page, person);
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
  const inSettings = (): Promise<string> =>
    troubleIn(person, ".settings:not([hidden]) .settings-foot");
  assert.equal(await valueAtLast(inSettings, why), why);
  assert.equal(await troubleIn(person), "", "it is said once");
  assert.equal(await areMarksKept(), false);

  chmodSync(folder, 0o755);
  await person.press("Reset all");
  assert.equal(await valueAtLast(areMarksKept, undefined), undefined);
  assert.equal(await valueAtLast(inSettings, ""), "");
});
