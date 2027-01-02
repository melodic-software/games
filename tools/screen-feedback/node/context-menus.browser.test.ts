import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Box } from "../core/shapes.ts";
import { about, stageAt } from "./fixtures/callouts.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { comment, middle, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const rowsOf = (person: Person) => (): Promise<(string | null)[]> =>
  person.look((root) =>
    [...root.querySelectorAll("[role=menu] .menu-row > span")].map((one) => one.textContent),
  );
const onMark = ["Open", "Send now", "Hide this mark", "Copy as text", "Delete"];
const inList = ["Open", "Send now", "Show the place", "Hide this mark", "Copy as text", "Delete"];
const onPage = ["Comment here", "Whole page", "Send all", "Hide marks", "Undo"];
async function restAfterChoosing(page: Page, person: Person, words: string): Promise<Point> {
  const at = await person.look((root, wanted) => {
    const row = [...root.querySelectorAll("[role=menuitem]")].find(
      (one) => one.querySelector("span")?.textContent === wanted,
    );
    const { x, y, width, height } = row?.getBoundingClientRect() ?? new DOMRect();
    return row && { x: x + width / 2, y: y + height / 2 };
  }, words);
  assert.ok(at, `The menu has no "${words}"`);
  await page.mouse.click(at.x, at.y);
  return at;
}
const rightClick = (page: Page, { x, y }: Point): Promise<void> =>
  page.mouse.click(x, y, { button: "right" });

async function heardByPage(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const rightClicked: string[] = [];
    Object.assign(globalThis, { rightClicked });
    document.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      rightClicked.push((event.target as Element).id);
    });
  });
  return () => page.evaluate(() => Reflect.get(globalThis, "rightClicked") as string[]);
}

const noticeOf = (person: Person): Promise<(Box & { words: string }) | undefined> =>
  person.look((root) => {
    const notice = root.querySelector(".notice");
    const { x = 0, y = 0, width = 0, height = 0 } = notice?.getBoundingClientRect() ?? {};
    return notice ? { words: notice.textContent, x, y, width, height } : undefined;
  });
const wordsOfNotice = (person: Person) => async () => (await noticeOf(person))?.words;
const gapTo = ({ x, y, width, height }: Box, point: Point): number =>
  Math.max(x - point.x, point.x - x - width, y - point.y, point.y - y - height);
const secondsOfNotice = 5;
const focusedOnPage = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.activeElement?.id);

for (const kind of kinds) {
  suite(`context menus in ${kind}`, { skip: whyNot(kind) }, () => {
    async function openWithComment(cleanUp: AsyncDisposableStack) {
      const { url } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await comment(page, person, "#save");
      await person.shows(["1"]);
      return { page, person, rows: rowsOf(person) };
    }
    const limits = { timeout: 60_000 };

    test(
      "a right-click on the number of a mark deletes it, and undo brings it back",
      limits,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person, rows } = await openWithComment(cleanUp);
        const pin = await person.pinAt("1");
        await rightClick(page, pin);
        assert.deepEqual(await valueAtLast(rows, onMark), onMark);
        const belowLine = await person.look((root) =>
          [...root.querySelectorAll("[role=menu] hr + .menu-row")].map((one) => one.textContent),
        );
        assert.deepEqual(belowLine, ["Delete"]);
        const pointer = await restAfterChoosing(page, person, "Delete");
        await person.shows([]);
        assert.deepEqual(await rows(), []);
        const notice = (await noticeOf(person)) ?? assert.fail("It says nothing");
        assert.equal(notice.words, "Comment deletedUndo");
        assert.ok(gapTo(notice, pointer) > 0, "it opens under the pointer");
        assert.ok(gapTo(notice, pin) < 20, JSON.stringify({ notice, pin }));
        await person.press("Undo");
        await person.shows(["1"]);
        assert.deepEqual(await person.numbers(), ["1"]);
        assert.equal(await noticeOf(person), undefined);
        await person.seesNoLonger("Send now");
      },
    );

    test(
      "a mark just put down goes by a right-click at the same place, and comes back",
      limits,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { url } = await serveWithTool(cleanUp);
        const page = await (await newProfile(kind, cleanUp)).newPage();
        await page.goto(`${url}page`);
        const person = await personAt(page);
        const rows = rowsOf(person);
        const ofNew = ["Hide this mark", "Delete"];
        await useTool(page, person, "Point");
        const at = await middle(page, "#save");
        await person.mark(at.x, at.y);
        await rightClick(page, at);
        assert.deepEqual(await valueAtLast(rows, ofNew), ofNew);
        await restAfterChoosing(page, person, "Delete");
        await person.seesNoLonger("Add");
        const words = wordsOfNotice(person);
        assert.equal(await valueAtLast(words, "Mark deletedUndo"), "Mark deletedUndo");
        await page.keyboard.press("Control+z");
        await person.sees("Add");
        assert.equal(await words(), undefined, "what is undone is not offered again");
        await rightClick(page, at);
        await valueAtLast(rows, ofNew);
        await restAfterChoosing(page, person, "Delete");
        await person.seesNoLonger("Add");
        await page.keyboard.press("Escape");
        assert.equal(await words(), undefined);
      },
    );

    test("the notice goes while the pointer rests where it clicked", limits, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openWithComment(cleanUp);
      const words = wordsOfNotice(person);
      const deleteIt = async (): Promise<Point> => {
        await rightClick(page, await person.pinAt("1"));
        const at = await restAfterChoosing(page, person, "Delete");
        await person.shows([]);
        return at;
      };
      await deleteIt();
      await page.waitForTimeout((secondsOfNotice - 1) * 1000);
      assert.equal(await words(), "Comment deletedUndo");
      await page.waitForTimeout(1500);
      assert.equal(await words(), undefined);
      await page.keyboard.press("Control+z");
      await person.shows(["1"]);

      await useTool(page, person, "Rectangle");
      await deleteIt();
      assert.equal(await words(), "Comment deletedUndo");
      await page.mouse.click(600, 600);
      assert.equal(await words(), undefined, "a press on the page closes it, with a tool on too");
    });

    test("the browser opens its own menu only where it copies and pastes", limits, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.addInitScript(() => {
        const stopped: boolean[] = [];
        Object.assign(globalThis, { stopped });
        addEventListener(
          "contextmenu",
          (event) => setTimeout(() => stopped.push(event.defaultPrevented)),
          true,
        );
      });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await comment(page, person, "#save");
      const isStopped = () =>
        page.evaluate(() => (Reflect.get(globalThis, "stopped") as boolean[]).splice(0));
      const middleOf = (selector: string): Promise<Point> =>
        person.look((root, wanted) => {
          const one = [...root.querySelectorAll(wanted)].find((each) => each.checkVisibility());
          const { x, y, width, height } = one?.getBoundingClientRect() ?? new DOMRect();
          return { x: x + width / 2, y: y + height / 2 };
        }, selector);
      for (const [selector, wanted] of [
        [".desk .title", true],
        [".thread", true],
        ["[aria-label=Settings]", true],
        ["input, textarea", false],
      ] as const) {
        await rightClick(page, await middleOf(selector));
        await page.keyboard.press("Escape");
        assert.deepEqual(await valueAtLast(isStopped, [wanted]), [wanted], selector);
      }
    });

    test("Ctrl+Z on the page undoes a deletion that was the last act", limits, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openWithComment(cleanUp);
      await page.evaluate(() => {
        const undone: string[] = [];
        Object.assign(globalThis, { undone });
        document.addEventListener("keydown", ({ key }) => key === "z" && undone.push(key));
      });
      const undone = () => page.evaluate(() => Reflect.get(globalThis, "undone") as string[]);
      async function deleteIt(): Promise<void> {
        await rightClick(page, await person.pinAt("1"));
        await restAfterChoosing(page, person, "Delete");
        await person.shows([]);
      }
      await deleteIt();
      await page.keyboard.press("Control+z");
      await person.shows(["1"]);
      assert.deepEqual(await undone(), []);
      await deleteIt();
      await page.focus("#note");
      await page.keyboard.press("Control+z");
      assert.deepEqual(await undone(), ["z"], "a field of the page keeps its own undo");
      await person.press("Settings");
      await page.mouse.click(600, 20);
      await page.keyboard.press("Control+z");
      assert.deepEqual(await undone(), ["z", "z"], "after another act the key is of the page");
      assert.deepEqual(await person.numbers(), []);
    });

    test("one comment is copied from its menu and from itself", limits, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openWithComment(cleanUp);
      if (kind === "chromium") {
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      }
      const words = wordsOfNotice(person);
      await rightClick(page, await person.pinAt("1"));
      await restAfterChoosing(page, person, "Copy as text");
      assert.equal(await valueAtLast(words, "Copied"), "Copied");
      await rightClick(page, await person.pinAt("1"));
      await restAfterChoosing(page, person, "Open");
      await person.write(" and there");
      await person.press("Copy as text");
      assert.equal(await valueAtLast(words, "Copied"), "Copied");
      if (kind === "chromium") {
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        assert.equal(copied.split("\n")[1], "1. Save: Here and there (Draft)");
      }
      await person.press("Add");
      await person.seesNoLonger("Send now");
      assert.equal(await words(), undefined, "a press beside it closes it");
    });

    test(
      "the keyboard opens the menu of a comment in the list, and Escape leads back",
      limits,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person, rows } = await openWithComment(cleanUp);
        const focusRow = () =>
          person.look((root) => root.querySelector<HTMLElement>(".thread")?.focus());
        for (const keys of ["ContextMenu", "Shift+F10"]) {
          await focusRow();
          await page.keyboard.press(keys);
          assert.deepEqual(await valueAtLast(rows, inList), inList, keys);
          await page.keyboard.press("ArrowDown");
          assert.equal(await person.focused(), "Send now");
          await page.keyboard.press("Escape");
          assert.deepEqual(await rows(), []);
          const isBack = await person.look((root) => root.activeElement?.matches(".thread"));
          assert.equal(isBack, true, keys);
        }
      },
    );

    test("Escape leads back to a comment that was drawn anew meanwhile", limits, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, rows } = await openWithComment(cleanUp);
      await person.look((root) => {
        const row = root.querySelector<HTMLElement>(".thread");
        Object.assign(globalThis, { row });
        row?.focus();
      });
      await page.keyboard.press("Shift+F10");
      assert.deepEqual(await valueAtLast(rows, inList), inList);
      await page.evaluate(() => document.querySelector("#save")?.remove());
      const isSame = () => page.evaluate(() => Reflect.get(globalThis, "row").isConnected);
      assert.equal(await valueAtLast(isSame, false), false);
      await page.keyboard.press("Escape");
      assert.deepEqual(await rows(), []);
      assert.equal(await person.look((root) => root.activeElement?.matches(".thread")), true);
    });

    test("while a tool is on, the page offers to comment there", limits, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, rows } = await openWithComment(cleanUp);
      await useTool(page, person, "Rectangle");
      const heard = await heardByPage(page);
      const heading = await middle(page, "h1");
      await rightClick(page, heading);
      assert.deepEqual(await valueAtLast(rows, onPage), onPage);
      await page.mouse.click(600, 600);
      assert.deepEqual(await rows(), [], "a press beside it only closes it");
      await person.shows(["1"]);
      await page.focus("#note");
      for (const open of [
        () => rightClick(page, heading),
        () => page.keyboard.press("Shift+F10"),
      ]) {
        await open();
        await valueAtLast(rows, onPage);
        await page.keyboard.press("Escape");
        assert.deepEqual(await rows(), []);
        assert.equal(await focusedOnPage(page), "note", "the focus is back where it was");
      }
      await rightClick(page, heading);
      await restAfterChoosing(page, person, "Comment here");
      await person.write("Larger");
      await person.press("Add");
      await person.shows(["1", "2"]);
      assert.deepEqual(await heard(), []);
    });

    test("while no tool is on, the page keeps its right-click", limits, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, rows } = await openWithComment(cleanUp);
      await page.evaluate(() => {
        const game = document.createElement("canvas");
        game.id = "game";
        game.style.cssText =
          "position: fixed; left: 500px; top: 300px; width: 200px; height: 200px";
        document.body.append(game);
      });
      const heard = await heardByPage(page);
      await rightClick(page, { x: 600, y: 400 });
      assert.deepEqual(await heard(), ["game"]);
      assert.deepEqual(await rows(), []);
    });
  });
}

test("a callout has a menu with its own actions", {
  skip: whyNot("chromium"),
  timeout: 60_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, showCallouts } = await stageAt(cleanUp, "/bays");
  await showCallouts(about("#row-1"));
  await person.sees("About #row-1");
  const middleOf = (selector: string): Promise<Point> =>
    person.look((root, wanted) => {
      const { x, y, width } = root.querySelector(wanted)?.getBoundingClientRect() ?? new DOMRect();
      return { x: x + width / 2, y: y + 8 };
    }, selector);
  const rows = rowsOf(person);
  const ofCard = ["Collapse", "Comment on callout A"];
  await rightClick(page, await middleOf(".callout"));
  assert.deepEqual(await valueAtLast(rows, ofCard), ofCard);
  await restAfterChoosing(page, person, "Collapse");
  await person.seesNoLonger("About #row-1");
  const ofBadge = ["Open", "Comment on callout A"];
  await rightClick(page, await middleOf(".callout-badge"));
  assert.deepEqual(await valueAtLast(rows, ofBadge), ofBadge);
  await restAfterChoosing(page, person, "Comment on callout A");
  await person.sees("Add");
});

test("a long press opens the menu of a mark and presses nothing", {
  skip: whyNot("chromium"),
  timeout: 60_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url } = await serveWithTool(cleanUp);
  const options = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const page = await (await newProfile("chromium", cleanUp, options)).newPage();
  await page.goto(`${url}page`);
  const person = await personAt(page);
  await useTool(page, person, "Point");
  const { x, y } = await middle(page, "#save");
  await person.mark(x, y);
  await person.write("Here");
  await person.press("Add");
  await person.seesNoLonger("Send now");
  const at = await person.pinAt("1");
  const driver = await page.context().newCDPSession(page);
  await driver.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  assert.deepEqual(await valueAtLast(rowsOf(person), onMark), onMark);
  await driver.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(300);
  assert.deepEqual(await rowsOf(person)(), onMark, "the finger that lifts chooses nothing");
  await restAfterChoosing(page, person, "Hide this mark");
  await person.shows([]);
  assert.deepEqual(await person.numbers(), []);
});
