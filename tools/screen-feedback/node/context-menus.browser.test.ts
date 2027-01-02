import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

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
const onMark = ["Open", "Hide this mark", "Copy as text", "Delete"];
const inList = ["Open", "Show the place", "Hide this mark", "Copy as text", "Delete"];
const onPage = ["Comment here", "Whole page", "Hide marks"];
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
        await rightClick(page, await person.pinAt("1"));
        assert.deepEqual(await valueAtLast(rows, onMark), onMark);
        await person.press("Delete");
        await person.shows([]);
        assert.deepEqual(await rows(), []);
        await person.press("Settings");
        await person.press("Undo");
        await person.shows(["1"]);
        assert.deepEqual(await person.numbers(), ["1"]);
      },
    );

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
          assert.equal(await person.focused(), "Show the place");
          await page.keyboard.press("Escape");
          assert.deepEqual(await rows(), []);
          const isBack = await person.look((root) => root.activeElement?.matches(".thread"));
          assert.equal(isBack, true, keys);
        }
      },
    );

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
      await rightClick(page, heading);
      await person.press("Comment here");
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
  await person.press("Hide this mark");
  await person.shows([]);
  assert.deepEqual(await person.numbers(), []);
});
