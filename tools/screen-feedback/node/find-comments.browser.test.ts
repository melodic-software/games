import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { type Person, personAt } from "./fixtures/person.ts";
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
  for (const one of [
    { comment: "c1", status: "done", text: "The title is wider" },
    { comment: "c2", status: "question", text: "How green?" },
  ] as const) {
    await ask({ word: "reply", replies: [one] });
  }
  await person.sees("How green?");
  return { page, person, ask };
}

suite("finding a comment in the list", () => {
  test("Open is chosen first, and arrows go to the other choices", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWithAnswers(cleanUp);
    assert.deepEqual(await listAtLast(person, ["2", "3"]), ["2", "3"]);
    await person.press("Resolved");
    assert.deepEqual(await listAtLast(person, ["1"]), ["1"]);
    await page.keyboard.press("ArrowRight");
    assert.deepEqual(await listAtLast(person, ["1", "2", "3"]), ["1", "2", "3"]);
    assert.equal(await person.focused(), "All");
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
      await person.sees("No results");
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Delete");
      assert.deepEqual(await listAtLast(person, ["2", "3"]), ["2", "3"]);
    },
  );

  test(
    "a press on Sort opens the orders, and the one by status has headings",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWithAnswers(cleanUp);
      await person.press("All");
      await person.press("Sort");
      await page.waitForTimeout(400);
      const order = (name: string): Promise<string | undefined> =>
        person.look(
          (root, words) =>
            [...root.querySelectorAll<HTMLElement>(".menu-row")].find((one) =>
              one.textContent?.startsWith(words),
            )?.title,
          name,
        );
      assert.equal(await order("Last updated"), "", "its name says it all");
      await person.press("Group by status");
      assert.deepEqual(await listAtLast(person, ["Read", "3", "Question", "2", "Resolved", "1"]), [
        "Read",
        "3",
        "Question",
        "2",
        "Resolved",
        "1",
      ]);
      await person.goToKey("Sort");
      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      assert.equal(await person.focused(), "Sort");
      assert.deepEqual(await listAtLast(person, ["2", "1", "3"]), ["2", "1", "3"]);
      await page.reload();
      const again = await personAt(page);
      await again.sees("How green?");
      assert.deepEqual(await listAtLast(again, ["2", "1", "3"]), ["2", "1", "3"]);
    },
  );

  for (const textSize of [100, 160]) {
    test(
      `numbers and headings start below the first key, text ${textSize} %`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person, ask } = await stageWithAnswers(cleanUp);
        await ask({ word: "set", scope: "user", name: "textSize", value: textSize });
        await person.press("All");
        await person.press("Sort");
        await page.waitForTimeout(400);
        await person.press("Group by status");
        await listAtLast(person, ["Read", "3", "Question", "2", "Resolved", "1"]);
        const startsOf = (place: string): Promise<number[]> =>
          person.look(
            (root, all) =>
              [...root.querySelectorAll(all)].map((one) => {
                const padding = Number.parseFloat(getComputedStyle(one).paddingLeft);
                return one.getBoundingClientRect().x + (one.matches("h3, .page") ? padding : 0);
              }),
            place,
          );
        const [line = 0] = await startsOf(".filters .radio-group");
        const starts = await startsOf(".threads :is(.page, .number)");
        assert.equal(starts.length, 6);
        assert.deepEqual(
          starts.filter((start) => Math.abs(start - line) > 0.5),
          [],
          `beside ${line}`,
        );
      },
    );
  }

  test(
    "Unread has the replies that nobody has read, and one key marks all as read",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWithAnswers(cleanUp);
      await person.press("Question 1");
      assert.deepEqual(await listAtLast(person, ["2"]), ["2"]);
      await person.press("Unread 2");
      assert.deepEqual(await listAtLast(person, ["1", "2"]), ["1", "2"]);
      await person.press("1");
      await person.sees("The title is wider");
      await person.press("Close");
      assert.deepEqual(await listAtLast(person, ["2"]), ["2"]);
      await person.press("Mark all as read");
      await person.sees("No unread reply.");
      await person.seesNoKey("Mark all as read");
      await page.reload();
      const again = await personAt(page);
      await again.seesKey("Question 1");
      await again.seesNoKey("Unread 1");
      await again.press("Files");
      await again.seesNoKey("Sort");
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
    await person.press("2");
    assert.deepEqual(await valueAtLast(opened, ["2"]), ["2"]);
    await page.keyboard.press("Escape");
    assert.deepEqual(await valueAtLast(opened, []), []);
  });
});
