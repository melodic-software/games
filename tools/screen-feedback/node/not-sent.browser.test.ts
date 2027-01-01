import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser, middle, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const sign = (count: number): string => `Not sent yet: ${count}`;

async function openWithOneNotSent(cleanUp: AsyncDisposableStack) {
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  const { x, y } = await middle(page, "#save");
  await useTool(page, person, "Point");
  await person.mark(x, y);
  await person.write("Wider");
  await person.press("Add");
  await person.seesNoLonger("Send now");
  await person.press("Fold");
  await person.seesKey(sign(1));
  return { loop, page, person };
}
async function opensIt(person: Person): Promise<void> {
  await person.press(sign(1));
  await person.seesKey("Send now");
  assert.equal(await person.words("Comment"), "Wider");
}
const toldBy = async (loop: Loop, words: "comments" | "listen") => {
  const { unsentCount, unsentSince } = await loop.ask(
    words === "listen" ? { word: words, seconds: 0.05 } : { word: words },
  );
  return { unsentCount, unsentSince };
};

suite("a small panel with a comment that is not sent", () => {
  test("says so after a reload and in every tab, and leads to it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openWithOneNotSent(cleanUp);
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.evaluate((url) => void window.open(url), `${loop.site}/page`),
    ]);
    await popup.waitForSelector("[data-screen-feedback]");
    const other = await personAt(popup);
    await other.seesKey(sign(1));
    await page.bringToFront();
    await page.reload();
    const again = await personAt(page);
    await opensIt(again);
    await again.press("Send now");
    for (const one of [again, other]) {
      await one.seesNoKey(sign(1));
    }
    await person.seesKey("Unfold");
  });

  test("says nothing more when it is deleted", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person } = await openWithOneNotSent(cleanUp);
    await opensIt(person);
    await person.press("Delete");
    await person.seesNoKey(sign(1));
  });

  test("the key to send says why it is off", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await openWithOneNotSent(cleanUp);
    await opensIt(person);
    await person.press("Send now");
    await person.seesNoKey("Send all");
    const at = await person.look((root) => {
      const key = [...root.querySelectorAll(".send .cap")].find((one) => one.checkVisibility());
      const { x = 0, y = 0, width = 0, height = 0 } = key?.getBoundingClientRect() ?? {};
      return { x: x + width / 2, y: y + height / 2 };
    });
    await page.mouse.move(at.x, at.y, { steps: 3 });
    const isTold = (): Promise<boolean> =>
      person.look((root) => {
        const tip = root.querySelector(".tip:popover-open .tip-description");
        return tip?.textContent === "Nothing waits to be sent.";
      });
    assert.equal(await valueAtLast(isTold, true), true);
  });

  test("leads from one comment to the next", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openWithOneNotSent(cleanUp);
    await person.press("Whole page");
    await person.write("Calmer");
    await person.press("Add");
    await person.seesKey(sign(2));
    const seen: string[] = [];
    for (const _ of ["first", "second", "first again"]) {
      await person.press(sign(2));
      await person.seesKey("Send now");
      seen.push(await person.words("Comment"));
    }
    assert.deepEqual(seen, ["Wider", "Calmer", "Wider"]);
    await page.keyboard.press("Escape");
  });

  test("tells the agent how many and since when, and no more", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const before = new Date().toISOString();
    const { loop, person } = await openWithOneNotSent(cleanUp);
    const told = await toldBy(loop, "comments");
    assert.equal(told.unsentCount, 1);
    assert.ok(told.unsentSince >= before && told.unsentSince <= new Date().toISOString());
    assert.deepEqual(await toldBy(loop, "listen"), told);
    assert.doesNotMatch(JSON.stringify(await loop.ask({ word: "comments" })), /Wider/);
    await person.press("Send all");
    await person.seesNoKey(sign(1));
    assert.deepEqual(await toldBy(loop, "comments"), { unsentCount: 0, unsentSince: undefined });
  });
});
