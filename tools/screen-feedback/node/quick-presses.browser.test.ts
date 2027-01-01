import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Person } from "./fixtures/person.ts";
import { cards, comment, inBrowser, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const switches = [
  { names: ["Show marks"], pressed: "Show marks false" },
  { names: ["Point"], pressed: "Point true" },
  { names: ["Settings"], pressed: "Settings true" },
  { names: ["Fold", "Unfold"], pressed: "Unfold null" },
  { names: ["Hide this mark", "Show this mark"], pressed: "Show this mark null", opens: "1" },
];

const stateOf = (person: Person, names: readonly string[]): Promise<string> =>
  person.look((root, wanted) => {
    const nameOf = (one: HTMLElement): string => (one.ariaLabel ?? one.textContent).trim();
    const key = [...root.querySelectorAll<HTMLElement>("button")].find(
      (one) => one.checkVisibility() && wanted.includes(nameOf(one)),
    );
    return key ? `${nameOf(key)} ${key.ariaPressed}` : "";
  }, names);

const pressTwiceAtOnce = (person: Person, names: readonly string[]): Promise<unknown> =>
  person.look(async (root, wanted) => {
    for (const _press of ["first", "second"]) {
      [...root.querySelectorAll<HTMLElement>("button")]
        .find(
          (one) =>
            one.checkVisibility() && wanted.includes((one.ariaLabel ?? one.textContent).trim()),
        )
        ?.click();
      await Promise.resolve();
    }
  }, names);

suite("a switch that is pressed twice without a pause is where it was", { concurrency: 4 }, () => {
  for (const { names, pressed, opens } of switches) {
    const [name = ""] = names;
    test(name, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards, 1280);
      await comment(page, person, "#north");
      if (opens !== undefined) {
        await person.press(opens);
      }
      await person.seesKey(name);

      await pressTwiceAtOnce(person, names);
      await person.press(name);
      assert.equal(await valueAtLast(() => stateOf(person, names), pressed), pressed);
    });
  }
});
