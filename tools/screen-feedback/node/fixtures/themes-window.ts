import assert from "node:assert/strict";
import { dirname, join } from "node:path";

import { keptSettings } from "./kept-settings.ts";
import { openLoop } from "./loop.ts";
import { type Person, personAt } from "./person.ts";
import { pressInSettings } from "./stage.ts";
import { valueAtLast } from "./value-at-last.ts";

export const groundOf = (person: Person): Promise<string> =>
  person.look((root) =>
    getComputedStyle(root.querySelector(".panel") ?? root.host).getPropertyValue("--paint"),
  );

export async function openThemes(cleanUp: AsyncDisposableStack) {
  const { open, folder, personFile } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await pressInSettings(person, "Themes");
  await person.sees("Neutral: built-in");
  const file = async (): Promise<unknown> => keptSettings(personFile);
  return {
    page,
    person,
    folder,
    themeFile: (name: string) => join(dirname(personFile), "themes", name),
    async keeps(wanted: unknown): Promise<void> {
      assert.deepEqual(await valueAtLast(file, wanted), wanted);
    },
    async wears(wanted: string): Promise<void> {
      assert.equal(await valueAtLast(() => groundOf(person), wanted), wanted);
    },
    async openAnother() {
      const popup = page.context().waitForEvent("page");
      await page.evaluate(() => void window.open(location.href));
      const other = await popup;
      await other.waitForSelector("[data-screen-feedback]");
      const otherPerson = await personAt(other);
      await pressInSettings(otherPerson, "Themes");
      await otherPerson.sees("Contrast");
      return { page: other, person: otherPerson };
    },
  };
}
