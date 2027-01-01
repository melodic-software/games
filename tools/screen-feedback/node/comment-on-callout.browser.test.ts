import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { setTimeout } from "node:timers/promises";

import type { Box } from "../core/shapes.ts";
import { about, inBrowser, isApart, type Stage, stageAt } from "./fixtures/callouts.ts";
import type { Person } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const nowhere: Box = { x: 0, y: 0, width: 0, height: 0 };

const boxesShown = async (person: Person): Promise<readonly [Box, Box]> => {
  const [editor = nowhere, card = nowhere] = await person.look((root) =>
    [".editor", ".callout[data-shown]"].map((selector) => {
      const { x, y, width, height } =
        root.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
      return { x, y, width, height };
    }),
  );
  return [editor, card];
};
const titleNow = (person: Person): Promise<string> =>
  person.look((root) => root.querySelector(".editor h2")?.textContent ?? "");

suite("a comment on a callout", { concurrency: 3 }, () => {
  const pressTwice = async ({ page, person }: Stage, name: string): Promise<void> => {
    const keys = await person.look((root) =>
      [...root.querySelectorAll("button")]
        .filter((one) => one.checkVisibility({ visibilityProperty: true }))
        .map((one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return { name: one.ariaLabel, x: x + width / 2, y: y + height / 2 };
        }),
    );
    const key = keys.find((one) => one.name === name);
    assert.ok(key, name);
    await page.mouse.dblclick(key.x, key.y);
  };

  test("a second quick press does not reach what comes to lie there", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/next");
    const { page, person, showCallouts } = stage;
    await page.evaluate(() => {
      document.body.innerHTML =
        '<button id="wide" style="position: fixed; inset: 0; width: 100%">Delete all</button>';
      for (const type of ["pointerdown", "click"]) {
        document.querySelector("#wide")?.addEventListener(type, (event) => {
          (event.currentTarget as Element).textContent += "!";
        });
      }
    });
    const pageSays = () => page.locator("#wide").textContent();
    await showCallouts(about("#wide"));
    await person.press("Callout A");
    await person.sees("About #wide");
    await pressTwice(stage, "Collapse callout A");
    await person.seesNoLonger("About #wide");
    assert.equal(await pageSays(), "Delete all");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "");
    await page.mouse.dblclick(400, 60);
    assert.equal(await pageSays(), "Delete all!!!!");
  });

  test("two quick presses on a key of a card still lead to the field", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/next");
    const { page, person, showCallouts } = stage;
    await person.press("Collapse");
    await showCallouts(about("#save"));
    await person.sees("About #save");
    await pressTwice(stage, "Comment on callout A");
    await person.sees("Add");
    await person.write("Agreed");
    const said = () =>
      person.look((root) => root.querySelector<HTMLTextAreaElement>(".editor textarea")?.value);
    assert.equal(await valueAtLast(said, "Agreed"), "Agreed");
    await page.keyboard.press("Escape");
    await person.seesNoLonger("Add");
    await person.sees("About #save");
  });

  test("the count of what is away leaves the editor, wherever that goes", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Collapse");
    await showCallouts(about("#save"), about("#nowhere"));
    await person.sees("Callouts without a place: 1");
    const boxes = () =>
      person.look((root) =>
        [".callouts-more", ".editor", ".editor h2"].map((selector) => {
          const { x, y, width, height } =
            root.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
          return { x, y, width, height };
        }),
      );
    const isFree = async () => {
      const [count = nowhere, editor = nowhere] = await boxes();
      return count.width > 0 && editor.width > 0 && isApart(count, editor);
    };
    const [atFirst] = await boxes();
    await person.press("Comment on callout A");
    await person.sees("Add");
    await setTimeout(500);
    for (const corner of [
      { x: 20, y: 700 },
      { x: 1260, y: 20 },
      { x: 20, y: 20 },
    ]) {
      const [, , { x, y } = nowhere] = await boxes();
      await page.mouse.move(x + 5, y + 5);
      await page.mouse.down();
      await page.mouse.move(corner.x, corner.y, { steps: 4 });
      await page.mouse.up();
      assert.equal(await valueAtLast(isFree, true), true, JSON.stringify([corner, await boxes()]));
    }
    await person.press("Close");
    const again = async () => (await boxes())[0];
    assert.deepEqual(await valueAtLast(again, atFirst), atFirst, "the place is free again");
  });

  test(
    "the count hides the words under it, also while the pointer is on it",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, showCallouts } = await stageAt(cleanUp, "/next");
      await showCallouts(about("#nowhere"));
      await person.press("Callouts without a place: 1");
      await showCallouts(about("#nowhere", "Again"));
      await person.sees("Callouts without a place: 1");
      const ground = () =>
        person.look((root) => {
          const more = root.querySelector(".callouts-more");
          return more?.matches(":hover") ? getComputedStyle(more).backgroundColor : "no pointer";
        });
      assert.match(await ground(), /^rgb\(/);
    },
  );

  test("it is about the thing, and names the callout that it answers", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageAt(cleanUp, "/next");
    const { page, person, showCallouts, ask } = stage;
    await showCallouts(about("#save", "Too loud"));
    await person.sees("Too loud");
    await pressTwice(stage, "Comment on callout A");
    await person.sees('About the callout "Too loud"');
    const isBesideThing = async () => {
      const [editor] = await boxesShown(person);
      const save = (await page.locator("#save").boundingBox()) ?? nowhere;
      return editor.y < save.y + save.height + 40 && save.y < editor.y + editor.height + 40;
    };
    await page.locator("#save").evaluate((save) => {
      save.style.cssText = "position: relative; top: 400px";
    });
    assert.ok(await valueAtLast(isBesideThing, true), "it follows, also after two presses");
    assert.equal(await titleNow(person), "Save");
    await person.write("Why?");
    await page.keyboard.press("Enter");
    await person.sees("Draft");
    const save = await page.locator("#save").boundingBox();
    const pin = await person.pinAt("1");
    assert.ok(save);
    assert.ok(Math.abs(pin.x - save.x) < 30 && Math.abs(pin.y - save.y) < 30, "at the thing");
    await person.press("Send all");
    await person.sees("Sent");
    const commentNow = async () => (await ask({ word: "comments" })).comments[0];
    const said = '#save, "[Save]" and your callout "Too loud\nChange it"';
    assert.equal((await commentNow()).about, said);
    await showCallouts(about("h1", "Too large"));
    await person.sees("Too large");
    const { about: after, place } = await commentNow();
    assert.deepEqual([after, place], [said, undefined], "also when the callout is replaced");
    assert.deepEqual(await person.numbers(), ["1"]);
  });

  test("a click on the card with Point says the same as its key", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, showCallouts } = await stageAt(cleanUp, "/next");
    await person.press("Collapse");
    await showCallouts(about("#save", "Too loud"));
    await person.sees("Too loud");
    const [, card] = await boxesShown(person);
    await person.press("Expand");
    await person.press("Point");
    await person.mayMark();
    await person.mark(card.x + 40, card.y + card.height - 4);
    await person.sees('About the callout "Too loud"');
    assert.equal(await titleNow(person), "Save");
  });

  test("a comment on a callout in a frame is about the thing there", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts, ask } = await stageAt(cleanUp, "/prototype");
    await showCallouts({ ...about("#save", "Too small"), frame: "#design" });
    await person.sees("Too small");
    await person.press("Comment on callout A");
    await person.sees('About the callout "Too small"');
    await person.write("Why?");
    await page.keyboard.press("Enter");
    await person.sees("Draft");
    await person.press("Send all");
    await person.sees("Sent");
    const [comment] = (await ask({ word: "comments" })).comments;
    assert.match(
      comment.about,
      /^#save, .* and your callout "Too small\nChange it", in the frame #design$/s,
    );
    assert.equal(comment.place, undefined);
  });

  test("without its thing the callout alone is what it is about", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts, ask } = await stageAt(cleanUp, "/next");
    await person.press("Collapse");
    await showCallouts(about("#save", "Too loud"), about("#nowhere", "Not there"));
    await person.sees("Too loud");
    await person.press("Callouts without a place: 1");
    await person.press("Comment on callout B");
    assert.equal(
      await valueAtLast(() => titleNow(person), "Callout: Not there"),
      "Callout: Not there",
    );
    await person.write("Which one?");
    await page.keyboard.press("Enter");
    await page.locator("#save").evaluate((save) => save.remove());
    await person.press("Callouts without a place");
    await person.press("Comment on callout A");
    assert.equal(
      await valueAtLast(() => titleNow(person), "Callout: Too loud"),
      "Callout: Too loud",
    );
    await person.write("It is gone");
    await page.keyboard.press("Enter");
    await person.press("Expand");
    await person.press("Send all");
    await person.sees("Sent");
    const { comments } = await ask({ word: "comments" });
    assert.deepEqual(
      comments.map((one: { about: string }) => one.about),
      ['your callout "[Not there\nChange it]"', 'your callout "[Too loud\nChange it]"'],
    );
  });

  for (const size of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`the editor leaves the thing and the card free, ${size.width} px`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, showCallouts } = await stageAt(cleanUp, "/next", size);
      if (size.width > 480) {
        await person.press("Collapse");
      }
      await page.locator("#save").evaluate((save) => {
        save.style.cssText = "position: absolute; right: 35%; top: 110px; padding: 10px";
      });
      await showCallouts(about("#save", "Too loud"));
      if (size.width < 500) {
        await person.press("Callout A");
      }
      await person.sees("Too loud");
      await person.press("Comment on callout A");
      await person.sees("Add");
      const isFree = async () => {
        const [editor, card] = await boxesShown(person);
        const save = (await page.locator("#save").boundingBox()) ?? nowhere;
        return editor.width > 0 && card.width > 0 && isApart(editor, card) && isApart(editor, save);
      };
      assert.ok(await valueAtLast(isFree, true), JSON.stringify(await boxesShown(person)));
      await person.write("It is as loud as the title. ".repeat(4));
      assert.ok(await valueAtLast(isFree, true), "after it has grown");
    });
  }
});
