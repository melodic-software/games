import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser, middle, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const sign = (count: number): string => `Drafts: ${count}`;

async function openWithOneDraft(cleanUp: AsyncDisposableStack) {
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
  await person.press("Collapse");
  await person.seesKey(sign(1));
  return { loop, page, person };
}
async function opensIt(person: Person): Promise<void> {
  await person.press(sign(1));
  await person.seesKey("Send now");
  assert.equal(await person.words("Comment"), "Wider");
}
const toldBy = async (loop: Loop, words: "comments" | "listen") => {
  const { draftCount, draftsSince } = await loop.ask(
    words === "listen" ? { word: words, seconds: 0.05 } : { word: words },
  );
  return { draftCount, draftsSince };
};

suite("a comment that is being written", () => {
  const isOpen = (person: Person): Promise<boolean> =>
    person.look((root) => root.querySelector(".editor")?.checkVisibility() ?? false);

  test(
    "waits as a draft on another page, and is open again after a reload",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { site, open } = await openLoop(cleanUp);
      const page = await open("/page?model=car");
      const person = await personAt(page);
      const { x, y } = await middle(page, "#save");
      await useTool(page, person, "Point");
      await person.mark(x, y);
      await person.write("Wider");
      await person.sees("Draft");
      await page.reload();
      const again = await personAt(page);
      await again.seesKey("Send now");
      assert.equal(await isOpen(again), true);
      await page.goto(`${site}/page?model=boat`);
      const elsewhere = await personAt(page);
      await elsewhere.seesKey(sign(1));
      assert.equal(await isOpen(elsewhere), false);
      await opensIt(elsewhere);
    },
  );
});

suite("a small panel with a draft", () => {
  test("says so after a reload and in every tab, and leads to it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openWithOneDraft(cleanUp);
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
    await person.seesKey("Expand");
  });

  test("says nothing more when it is deleted", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person } = await openWithOneDraft(cleanUp);
    await opensIt(person);
    await person.press("Delete");
    await person.seesNoKey(sign(1));
  });

  test("the key to send says why it is off", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page } = await openWithOneDraft(cleanUp);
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
        return tip?.textContent === "No drafts.";
      });
    assert.equal(await valueAtLast(isTold, true), true);
  });

  test("leads from one comment to the next", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openWithOneDraft(cleanUp);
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
    const { loop, person } = await openWithOneDraft(cleanUp);
    const told = await toldBy(loop, "comments");
    assert.equal(told.draftCount, 1);
    assert.ok(told.draftsSince >= before && told.draftsSince <= new Date().toISOString());
    assert.deepEqual(await toldBy(loop, "listen"), told);
    assert.doesNotMatch(JSON.stringify(await loop.ask({ word: "comments" })), /Wider/);
    await person.press("Send all");
    await person.seesNoKey(sign(1));
    assert.deepEqual(await toldBy(loop, "comments"), { draftCount: 0, draftsSince: undefined });
  });
});
