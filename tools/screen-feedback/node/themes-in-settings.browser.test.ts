import assert from "node:assert/strict";
import { test } from "node:test";

import { asked, atRow } from "./fixtures/asked.ts";
import type { Person } from "./fixtures/person.ts";
import { cards, inBrowser, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const keysThatOpen = (person: Person): Promise<(string | null)[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".panel .keys .opens-window")]
      .filter((key) => key.checkVisibility())
      .map((key) => key.ariaLabel),
  );
const cutInHead = (person: Person): Promise<(string | null)[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".presence-says, .presence-says *")]
      .filter((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth > 0)
      .map((one) => one.textContent),
  );

for (const width of [1280, 390]) {
  test(`at ${width} px the head says in full what the agent is doing`, inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, ask } = await stageWith(cleanUp, cards, width);
    await ask({ word: "progress", text: "Comment 1 · Changing the size" });
    await person.sees("Changing the size");
    assert.deepEqual(await valueAtLast(() => cutInHead(person), []), []);
    assert.deepEqual(await keysThatOpen(person), ["Settings"]);
  });
}

test(
  "the themes stand first in the settings, and Settings goes back to them",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person } = await stageWith(cleanUp, cards);
    await person.press("Settings");
    const first = await person.look(
      (root) => root.querySelector(".settings:not([hidden]) :is(button, input)")?.textContent,
    );
    assert.equal(first, "Themes");
    await person.pressByKeyboard("Themes");
    await person.sees("Contrast: AA");
    const isLatched = (): Promise<string | null | undefined> =>
      person.look(
        (root) => root.querySelector('.opens-window[aria-label="Settings"]')?.ariaPressed,
      );
    assert.equal(await isLatched(), "true");
    await person.press("Settings");
    await person.seesNoLonger("Contrast: AA");
    await person.sees("Reset layout");
    assert.equal(await isLatched(), "true");
    await person.pressByKeyboard("Themes");
    await person.sees("Contrast: AA");
    await person.press("Settings");
    await person.press("Settings");
    await person.seesNoLonger("Reset layout");
    assert.equal(await isLatched(), "false");
  },
);

for (const reducedMotion of ["reduce", "no-preference"] as const) {
  test(
    `by keyboard too the way back leads to the settings, motion ${reducedMotion}`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards);
      await page.emulateMedia({ reducedMotion });
      await person.press("Settings");
      await person.pressByKeyboard("Themes");
      await person.sees("Contrast: AA");
      await person.pressByKeyboard("Settings");
      await person.seesNoLonger("Contrast: AA");
      const focused = await person.look((root) => root.activeElement?.ariaLabel);
      assert.equal(focused, "Settings", "the focus stays on the key");
      await person.pressByKeyboard("Themes");
      await person.sees("Contrast: AA");
    },
  );
}

test("a request has no key for the themes in its head", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person } = await asked(cleanUp, "approve", atRow);
  await person.press("Details");
  assert.deepEqual(await keysThatOpen(person), ["Settings"]);
});
