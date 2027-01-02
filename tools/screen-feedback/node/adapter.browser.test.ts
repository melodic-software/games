import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import {
  handOverBall,
  handOverLatePicture,
  moveBall,
  removeBall,
} from "./fixtures/sample-adapter.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const leftOfMark = (person: Person): Promise<number> =>
  person.look((root) => {
    const [path] = [...root.querySelectorAll(".marks .line path")].filter(
      (one) => one.getClientRects().length > 0,
    );
    return Math.round(path?.getBoundingClientRect().x ?? Number.NaN);
  });

const rows = (person: Person): Promise<string[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".thread :is(.words, .status)")].map((one) => one.textContent.trim()),
  );

suite("what a page hands over", () => {
  test(
    "a comment whose screenshot does not come is called being sent at once, and goes without it",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask } = await openLoop(cleanUp);
      const page = await open("/game");
      await handOverLatePicture(page);
      const person = await personAt(page);
      await person.press("Point");
      await person.mark(400, 300);
      await person.write("Faster");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sending");
      await person.seesNoLonger("Draft");
      await person.seesNoLonger("Sending");
      const [, status] = await rows(person);
      assert.equal(status, "Sent · No screenshot: the page did not answer in time.");
      const { text } = (await ask({ word: "comments", comment: "c1" })).comment;
      assert.equal(text, "Faster");
    },
  );

  test("a collapsed panel shows on its key that a comment is being sent", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/game");
    await handOverLatePicture(page);
    const person = await personAt(page);
    await person.press("Collapse");
    await person.press("Point");
    await person.mark(400, 300);
    await person.write("Faster");
    const key = (): Promise<unknown> =>
      person.look((root) => {
        const [one] = [...root.querySelectorAll("button")].filter(
          ({ ariaLabel }) => ariaLabel === "Expand",
        );
        const words = one && (one.ariaDescription || one.title || one.ariaLabel);
        return [words, one?.querySelectorAll(".icon-versions").length];
      });
    await page.keyboard.press("Control+Enter");
    await valueAtLast(key, ["Sending", 1]);
    await person.seesAllSent();
    assert.deepEqual(await key(), ["Expand", 0]);
  });

  test(
    "a mark on a thing that a game draws names it, follows it and misses it",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask } = await openLoop(cleanUp);
      const page = await open("/game");
      await handOverBall(page);
      const person = await personAt(page);
      await person.press("Point");
      await person.mark(400, 300);
      await person.write("Faster");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      const read = async () => (await ask({ word: "comments", comment: "c1" })).comment;
      assert.equal((await read()).about, "a point in #game on Ball");

      assert.deepEqual(await rows(person), ["Ball Faster", "Sent"]);
      const before = await leftOfMark(person);
      await moveBall(page, 100);
      assert.equal(await valueAtLast(() => leftOfMark(person), before + 100), before + 100);
      assert.equal((await read()).place, undefined);

      await removeBall(page);
      await person.sees("Its place is uncertain");
      assert.match((await read()).place, /uncertain/);
    },
  );

  test(
    "a page whose things are faulty is marked as before, and hears it once",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask } = await openLoop(cleanUp);
      const page = await open("/game");
      const reported: string[] = [];
      page.on("pageerror", ({ message }) => reported.push(message));
      await page.evaluate(() => {
        Object.assign(globalThis, {
          screenFeedback: { objects: { hitTest: () => ({ name: "Ball" }) } },
        });
      });
      const person = await personAt(page);
      await person.press("Point");
      await person.mayMark();
      await page.mouse.move(380, 300);
      await person.mark(400, 300);
      await person.write("Faster");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      const { about } = (await ask({ word: "comments", comment: "c1" })).comment;
      assert.equal(about, "a point in #game");
      assert.equal(reported.length, 1);
    },
  );
});
