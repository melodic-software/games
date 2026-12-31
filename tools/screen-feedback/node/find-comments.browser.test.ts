import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Person } from "./fixtures/person.ts";
import { cards, comment, inBrowser, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const listNow = (person: Person): Promise<string[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".threads > li")].map(
      (row) => row.querySelector("h3, .number")?.textContent ?? "",
    ),
  );
const listAtLast = (person: Person, wanted: readonly string[]): Promise<readonly string[]> =>
  valueAtLast<readonly string[]>(() => listNow(person), wanted);

async function stageWithAnswers(cleanUp: AsyncDisposableStack) {
  const { page, person, ask } = await stageWith(cleanUp, cards);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const thing of ["h1", "#north", "#south"]) {
    await comment(page, person, thing);
  }
  await person.press("Send all");
  const [{ id }] = (await ask({ word: "listen" })).batches;
  await ask({ word: "ack", batch: id });
  for (const answer of [
    { comment: "c1", status: "done", words: "The title is wider" },
    { comment: "c2", status: "question", words: "How green?" },
  ] as const) {
    await ask({ word: "answer", answers: [answer] });
  }
  await person.sees("How green?");
  return { page, person };
}

suite("finding a comment in the list", () => {
  test("Open is chosen first, and each choice says how many there are", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWithAnswers(cleanUp);
    assert.deepEqual(await listAtLast(person, ["2", "3"]), ["2", "3"]);
    await person.press("Done1");
    assert.deepEqual(await listAtLast(person, ["1"]), ["1"]);
    await page.keyboard.press("ArrowRight");
    assert.deepEqual(await listAtLast(person, ["1", "2", "3"]), ["1", "2", "3"]);
    assert.equal(await person.focused(), "All3");
  });

  test(
    "a search finds the words of the agent too, and says when nothing fits",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWithAnswers(cleanUp);
      await person.look((root) => root.querySelector<HTMLElement>(".search")?.focus());
      await page.keyboard.type("GREEN");
      assert.deepEqual(await listAtLast(person, ["2"]), ["2"]);
      await page.keyboard.type("er");
      assert.deepEqual(await listAtLast(person, []), []);
      await person.sees("No comment fits.");
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Delete");
      assert.deepEqual(await listAtLast(person, ["2", "3"]), ["2", "3"]);
    },
  );

  test(
    "a press on Sort opens the orders, and the one of the agent has headings",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWithAnswers(cleanUp);
      await person.press("All3");
      await person.press("Sort");
      await page.waitForTimeout(400);
      await person.press("Order of the agent");
      assert.deepEqual(await listAtLast(person, ["Next", "3", "Question", "2", "Finished", "1"]), [
        "Next",
        "3",
        "Question",
        "2",
        "Finished",
        "1",
      ]);
      await person.goToKey("Sort");
      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      assert.equal(await person.focused(), "Sort");
      assert.deepEqual(await listAtLast(person, ["2", "1", "3"]), ["2", "1", "3"]);
    },
  );

  test("the list marks the comment that is open", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWithAnswers(cleanUp);
    const opened = (): Promise<string[]> =>
      person.look((root) =>
        [...root.querySelectorAll('.thread[aria-current="true"] .number')].map(
          ({ textContent }) => textContent,
        ),
      );
    await person.press("Answer comment 2");
    assert.deepEqual(await valueAtLast(opened, ["2"]), ["2"]);
    await page.keyboard.press("Escape");
    assert.deepEqual(await valueAtLast(opened, []), []);
  });
});
