import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const neutral = "#f5f5f6";
const light = "#f3f5ee";

const groundOf = (person: Person) => (): Promise<string | undefined> =>
  person.look((root) => {
    const panel = root.querySelector(".panel");
    return panel ? getComputedStyle(panel).getPropertyValue("--paint") : undefined;
  });
const rowsOf = (person: Person) => (): Promise<(string | null)[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".row")]
      .filter((one) => one.checkVisibility())
      .map((one) => one.querySelector(".row-name")?.textContent ?? null),
  );

async function openThemes(cleanUp: AsyncDisposableStack) {
  const { open, personFile } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await person.press("Themes");
  const ground = groundOf(person);
  const rows = rowsOf(person);
  const file = async (): Promise<unknown> =>
    existsSync(personFile) ? JSON.parse(readFileSync(personFile, "utf8")) : {};
  return {
    page,
    person,
    openAnother: () => openAnother(page),
    async wears(wanted: string): Promise<void> {
      assert.equal(await valueAtLast(ground, wanted), wanted);
    },
    async lists(wanted: readonly string[]): Promise<void> {
      assert.deepEqual(await valueAtLast(rows, [...wanted]), wanted);
    },
    async keeps(wanted: unknown): Promise<void> {
      assert.deepEqual(await valueAtLast(file, wanted), wanted);
    },
  };
}
async function openAnother(page: Page): Promise<Person> {
  const popup = page.context().waitForEvent("page");
  await page.evaluate(() => void window.open(location.href));
  const other = await popup;
  await other.waitForSelector("[data-screen-feedback]");
  const person = await personAt(other);
  await person.sees("Agent: Offline");
  await page.bringToFront();
  return person;
}

test(
  "the theme before is seen for as long as X is down, and nothing is kept",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, openAnother, wears, keeps } = await openThemes(cleanUp);
    const other = await openAnother();
    await person.pressByKeyboard("Use the theme Light");
    await person.sees("Hold X: Neutral");
    await wears(light);
    await page.keyboard.down("x");
    await wears(neutral);
    await keeps({ theme: "Light" });
    assert.equal(await groundOf(other)(), light);
    await page.keyboard.up("x");
    await wears(light);
    await page.keyboard.down("x");
    await wears(neutral);
    await page.keyboard.press("Escape");
    await wears(light);
    await page.keyboard.up("x");
  },
);

test(
  "a value is found by a part of its name, and only the changed ones can be listed",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, lists, keeps } = await openThemes(cleanUp);
    await person.pressByKeyboard("Edit look");
    await page.keyboard.press("/");
    await person.write("depth");
    await lists(["Shadow", "Depth of keys", "Opacity"]);
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowRight");
    await keeps({ shadow: 110 });
    await page.keyboard.press("Escape");
    assert.equal((await rowsOf(person)()).length > 30, true);
    await person.pressByKeyboard("Changed");
    await lists(["Shadow"]);
    await person.goToKey("Find a value");
    await person.write("nothing such");
    await person.sees('No value is called "nothing such".');
    await person.pressByKeyboard("Show every value");
    await person.pressByKeyboard("Changed");
    await lists(["Shadow"]);
  },
);

test("a value that goes back at once is kept as it was", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, keeps } = await openThemes(cleanUp);
  await person.pressByKeyboard("Edit look");
  await person.goToKey("Shadow");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await keeps({ shadow: 100 });
});

test("two looks are compared, and each is worn whole", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, wears, keeps } = await openThemes(cleanUp);
  await person.pressByKeyboard("Use the theme Light");
  await person.sees("Light: ready-made");
  await person.pressByKeyboard("Edit look");
  await person.goToKey("Shadow");
  await page.keyboard.press("ArrowRight");
  await keeps({ theme: "Light", shadow: 110 });
  await page.keyboard.press("b");
  await person.sees("Hold to see B");
  await person.pressByKeyboard("Put another set in B");
  await person.pressByKeyboard("Neutral");
  await person.goToKey("Shadow");
  await page.keyboard.down("x");
  await wears(neutral);
  await keeps({ theme: "Light", shadow: 110 });
  await page.keyboard.up("x");
  await wears(light);
  await person.look((root) => root.querySelector<HTMLElement>(".set-b")?.focus());
  await page.keyboard.press("Enter");
  await wears(neutral);
  await person.sees("Neutral: ready-made");
  await keeps({});
  await person.look((root) => root.querySelector<HTMLElement>(".set-a")?.focus());
  await page.keyboard.press("Enter");
  await wears(light);
  await keeps({ theme: "Light", shadow: 110 });
});
