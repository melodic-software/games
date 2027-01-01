import assert from "node:assert/strict";
import { test } from "node:test";

import { drivenAt, looks, marked, runOn, unfolded } from "./fixtures/acceptance.ts";
import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const marksAreShown = (root: ShadowRoot): string | null | undefined =>
  root.querySelector("[aria-label='Show marks']")?.ariaPressed;
const middleOfMarks = (root: ShadowRoot): { x: number; y: number } | undefined => {
  const box = root.querySelector("[aria-label='Show marks']")?.getBoundingClientRect();
  return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const middleOfDelete = (root: ShadowRoot): { x: number; y: number } | undefined => {
  const box = root.querySelector("[aria-label='Delete: Dawn']")?.getBoundingClientRect();
  return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

for (const kind of kinds) {
  for (const pause of [0, 30, 120]) {
    test(`${kind}: pressed again after ${pause} ms`, { timeout: 500_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveWithTool(cleanUp);
      const profile = await newProfile(kind, cleanUp);
      if (kind !== "chromium") {
        await noteRoots(profile);
      }
      const page = await profile.newPage();
      await page.goto(`${url}acceptance/plants`);
      const run = await runOn(page, `again/${kind}-${pause}`, { looks: false });
      await page.waitForTimeout(1200);
      await unfolded(run);
      await marked(run, "#new");
      await run.write("One mark");
      await run.press("Add");
      let wrong = 0;
      for (let round = 1; round <= 120; round += 1) {
        const times = 2 + (round % 2);
        const before = await run.person.look(marksAreShown);
        const at = await run.person.look(middleOfMarks);
        assert.ok(at);
        for (let time = 0; time < times; time += 1) {
          await page.mouse.click(at.x, at.y);
          await page.waitForTimeout(pause);
        }
        await page.waitForTimeout(700);
        const after = await run.person.look(marksAreShown);
        if ((before === after) !== (times % 2 === 0)) {
          wrong += 1;
          run.note(`${times} presses in round ${round}: ${before} > ${after} WRONG`);
        }
      }
      run.note(`TOTAL ${kind}, ${pause} ms: ${wrong} of 120 rounds wrong`);
    });
  }
}

for (const name of ["zoom-200", "390-light", "1280-light"]) {
  test(`a refused action is pressed twice at ${name}`, { timeout: 300_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `again/twice-${name}`, "/acceptance/house", looks[name]);
    const { page, person, step, press, note } = run;
    await unfolded(run);
    const air = (): Promise<string | null> => page.locator("#air").textContent();
    await step("the lists", () => press("Lists of the page"));
    const at = await person.look(middleOfDelete);
    assert.ok(at);
    note(`PAGE before: ${await air()}`);
    await step("pressed once", () => page.mouse.click(at.x, at.y));
    await page.waitForTimeout(1200);
    note(`PAGE after one press: ${await air()}`);
    await step("pressed twice", () => page.mouse.click(at.x, at.y));
    await page.waitForTimeout(1200);
    note(`PAGE after the second press: ${await air()}`);
  });
}
