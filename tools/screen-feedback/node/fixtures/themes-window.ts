import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { openLoop } from "./loop.ts";
import { type Person, personAt } from "./person.ts";
import { valueAtLast } from "./value-at-last.ts";

export const groundOf = (person: Person): Promise<string> =>
  person.look((root) =>
    getComputedStyle(root.querySelector(".panel") ?? root.host).getPropertyValue("--paint"),
  );

export async function openThemes(cleanUp: AsyncDisposableStack) {
  const { open, folder, personFile } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await person.press("Themes");
  await person.sees("Neutral: ready-made");
  const file = async (): Promise<unknown> =>
    existsSync(personFile) ? JSON.parse(readFileSync(personFile, "utf8")) : {};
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
      await otherPerson.press("Themes");
      await otherPerson.sees("ready-made");
      return { page: other, person: otherPerson };
    },
  };
}
