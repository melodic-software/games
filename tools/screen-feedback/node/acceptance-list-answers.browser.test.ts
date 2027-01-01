import assert from "node:assert/strict";
import { test } from "node:test";

import { drivenAt, looks, unfolded } from "./fixtures/acceptance.ts";

const wide390 = { viewport: { width: 390, height: 844 } };
const allLooks = { ...looks, "390-mouse": wide390 } as const;
const long =
  "The levels stay, because somebody else is playing them now. Try it again when the round is over, or ask the person who made them.";
const reader = (source: string): ((root: ShadowRoot) => string) =>
  ({ toString: () => source }) as unknown as (root: ShadowRoot) => string;
const covered = reader(`(root) => {
  const told = root.querySelector(".page-lists + .told") ?? [...root.querySelectorAll(".settings > .told")].at(-1);
  if (!told || !told.textContent) return "no answer";
  const a = told.getBoundingClientRect();
  const under = [...root.querySelectorAll(".page-lists h3, .page-lists li > span, .page-lists button, .settings h3, .settings li > span, .settings li button")].filter((one) => {
    const r = one.getBoundingClientRect();
    const [w, h] = [Math.min(a.right, r.right) - Math.max(a.left, r.left), Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top)];
    return w > 0 && h > 0 && w * h > 0.3 * r.width * r.height;
  }).map((one) => one.ariaLabel ?? one.textContent);
  return (told.classList.contains("at-top") ? "at the top" : "at the bottom") + ", " + Math.round(a.height) + " px high at " + Math.round(a.top) + ", over: " + ([...new Set(under)].join(" | ") || "nothing");
}`);
const keyUnder = `(root) => {
  const told = root.querySelector(".page-lists + .told");
  if (!told || !told.textContent) return null;
  const a = told.getBoundingClientRect();
  for (const key of root.querySelectorAll(".page-lists button")) {
    const r = key.getBoundingClientRect(); const [top, bottom] = [Math.max(a.top, r.top), Math.min(a.bottom, r.bottom)];
    const [x, y] = [r.x + r.width / 2, (top + bottom) / 2];
    if (bottom - top > 4 && x > a.left && x < a.right && key.ariaLabel.startsWith("Load")) return { x, y, name: key.ariaLabel + ", " + Math.round(bottom - top) + " of " + Math.round(r.height) + " px under the answer" };
  }
  return null;
}`;
const findKeyUnder = reader(keyUnder) as unknown as (
  root: ShadowRoot,
) => { x: number; y: number; name: string } | null;

for (const [name, options] of Object.entries(allLooks)) {
  test(`the answer of a list at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `answers-of-lists-${name}`, "/acceptance/house", options);
    const { page, person, step, press, note, hit } = run;
    await unfolded(run);
    const air = (): Promise<string | null> => page.locator("#air").textContent();
    const look = async (when: string): Promise<void> =>
      note(`${when}: ${await person.look(covered)}`);
    for (const count of [2, 12]) {
      await step(`a list of ${count}`, async () => {
        await page.evaluate(
          ({ count: many, long: words }) => {
            const { lists } = Reflect.get(globalThis, "screenFeedback");
            lists.read = () => [
              {
                id: "levels",
                title: "Levels",
                entries: Array.from({ length: many }, (_, at) => ({
                  id: `l${at}`,
                  title: `Level ${at + 1}`,
                  actions: [
                    { id: "load", title: "Load" },
                    { id: "delete", title: "Delete", refusedBecause: words },
                  ],
                })),
              },
            ];
          },
          { count, long },
        );
        if (!(await run.has("Delete: Level 1"))) {
          await press("Lists of the page");
        }
        await page.evaluate("show()");
        await page.waitForTimeout(600);
        note(`ENTRIES wanted ${count}: last one there ${await run.has(`Delete: Level ${count}`)}`);
      });
      for (const level of count === 2 ? [1, 2] : [1, 3, 5, 12]) {
        await step(`refused ${level} of ${count}`, async () => {
          await press(`Delete: Level ${level}`);
          await page.waitForTimeout(400);
          await look(`REFUSED ${level} of ${count}`);
        });
        await step(`pressed on the answer ${level} of ${count}`, async () => {
          const at = await person.look(findKeyUnder);
          const before = await air();
          if (at) {
            await hit(at);
            await page.waitForTimeout(1200);
          }
          note(
            `PRESSED ON THE ANSWER ${level} of ${count}: ${at ? `hidden key "${at.name}"` : "no key under it"}; page ${before === (await air()) ? "unchanged" : `CHANGED from "${before}" to "${await air()}"`}`,
          );
        });
      }
      await step(`how long it stays with ${count}`, async () => {
        await press("Delete: Level 1");
        for (const [at, pause] of [1, 9, 20].entries()) {
          await page.waitForTimeout(pause * 1000);
          await look(`STAYS ${count}, ${[1, 10, 30][at]} s`);
        }
        await page.mouse.move(200, 200);
        await page.waitForTimeout(500);
        await look(`STAYS ${count}, pointer gone`);
      });
      await step(`Escape with ${count}`, async () => {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
        note(
          `ESCAPE ${count}: the lists are ${(await run.has("Delete: Level 1")) ? "open" : "closed"}`,
        );
        if (!(await run.has("Delete: Level 1"))) {
          await press("Lists of the page");
        }
        await page.waitForTimeout(400);
        await look(`OPENED AGAIN ${count}`);
        await press("Delete: Level 1");
        await press("Load: Level 2");
        await page.waitForTimeout(1200);
        await look(`AFTER AN ACTION THAT WORKS ${count}`);
      });
    }
    assert.deepEqual(run.failed(), []);
  });
}
