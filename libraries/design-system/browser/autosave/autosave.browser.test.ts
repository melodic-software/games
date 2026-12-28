import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import type { Page } from "@melodic-software/browser-fixtures";

import { inBrowser, openExample } from "#open-example.ts";

async function openWhereTimeStands(t: TestContext): Promise<Page> {
  const page = await openExample(t);
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.evaluate(async () => {
    const { saving }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const sent: string[] = [];
    const states: string[] = [];
    const answers: PromiseWithResolvers<void>[] = [];
    const keeper = saving<string>({
      send(words) {
        const answer = Promise.withResolvers<void>();
        sent.push(words);
        answers.push(answer);
        return answer.promise;
      },
      told: (state) => states.push(state),
    });
    const isAskedBeforeClosing = (): boolean =>
      !dispatchEvent(new Event("beforeunload", { cancelable: true }));
    Object.assign(globalThis, { answers, isAskedBeforeClosing, keeper, sent, states });
  });
  return page;
}
const seen = (page: Page) =>
  page.evaluate(() => {
    const [keeper, sent, states, isAsked] = [
      Reflect.get(globalThis, "keeper"),
      Reflect.get(globalThis, "sent"),
      Reflect.get(globalThis, "states"),
      Reflect.get(globalThis, "isAskedBeforeClosing"),
    ];
    return {
      words: keeper.node.textContent as string,
      sent: [...sent] as string[],
      states: states.splice(0) as string[],
      isAsked: isAsked() as boolean,
    };
  });
const give = (page: Page, words: string, wait?: number): Promise<void> =>
  page.evaluate(([one, soon]) => Reflect.get(globalThis, "keeper").give(one, soon), [
    words,
    wait,
  ] as const);
const answer = (page: Page, how: "resolve" | "reject"): Promise<void> =>
  page.evaluate((one) => Reflect.get(globalThis, "answers").at(-1)[one](), how);

test(
  "what is given is saved, and the page asks before it closes too early",
  inBrowser,
  async (t) => {
    const page = await openWhereTimeStands(t);
    assert.deepEqual(await seen(page), { words: "", sent: [], states: ["empty"], isAsked: false });
    await give(page, "F", 400);
    await give(page, "First", 400);
    assert.equal((await seen(page)).isAsked, true, "it still waits");
    await page.clock.runFor(400);
    const during = await seen(page);
    assert.deepEqual(during, {
      words: "Saving",
      sent: ["First"],
      states: ["saving"],
      isAsked: true,
    });
    await answer(page, "resolve");
    await page.clock.runFor(300);
    const later = await seen(page);
    assert.deepEqual(later, { words: "Saved", sent: ["First"], states: ["saved"], isAsked: false });
  },
);

test("what fails is sent again until it is saved, and the newest wins", inBrowser, async (t) => {
  const page = await openWhereTimeStands(t);
  await give(page, "First");
  await page.clock.runFor(0);
  await answer(page, "reject");
  await page.clock.runFor(300);
  assert.equal((await seen(page)).words, "Not saved. Trying again.");
  await page.clock.runFor(2500);
  assert.deepEqual((await seen(page)).sent, ["First", "First"]);
  await give(page, "First, and more");
  await page.clock.runFor(0);
  assert.equal((await seen(page)).sent.length, 2, "one after the other");
  await answer(page, "reject");
  await page.clock.runFor(2500);
  const { sent, isAsked } = await seen(page);
  assert.deepEqual(sent, ["First", "First", "First, and more"], "the older one is not sent again");
  assert.ok(isAsked);
  await answer(page, "resolve");
  await page.clock.runFor(300);
  assert.deepEqual(await seen(page), { words: "Saved", sent, states: ["saved"], isAsked: false });
});

test("a program that never answers counts as a failure", inBrowser, async (t) => {
  const page = await openWhereTimeStands(t);
  await give(page, "First");
  await page.clock.runFor(10_000);
  assert.equal((await seen(page)).words, "Not saved. Trying again.");
  await page.clock.runFor(2500);
  assert.equal((await seen(page)).sent.length, 2);
});
