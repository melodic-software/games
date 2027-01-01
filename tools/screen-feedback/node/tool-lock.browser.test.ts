import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { places } from "./fixtures/places.ts";
import {
  cards,
  inBrowser,
  lockTool,
  middle,
  type Stage,
  stageWith,
  useTool,
} from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byTouch } from "./fixtures/ways.ts";

type Box = readonly [number, number, number, number];
const panelBox = (person: Person): Promise<Box> =>
  person.look((root) => {
    const { x, y, width, height } =
      root.querySelector(".desk")?.getBoundingClientRect() ?? new DOMRect();
    return [x, y, width, height].map(Math.round) as unknown as Box;
  });
async function stageOf(cleanUp: AsyncDisposableStack): Promise<Stage> {
  const stage = await stageWith(cleanUp, `<style>h1, p { width: 120px }</style>${cards}`, 1280);
  await stage.page.emulateMedia({ reducedMotion: "no-preference" });
  await stage.person.seesKey("Point");
  return stage;
}
const byKeyOfTool = (page: Page, person: Person): Promise<void> => useTool(page, person, "Point");
const byShortcut = (page: Page): Promise<void> => page.keyboard.press("Alt+Shift+KeyF");

suite("a tool goes off after one mark", () => {
  for (const [way, choose] of [
    ["its key", byKeyOfTool],
    ["its shortcut", byShortcut],
  ] as const) {
    test(`chosen by ${way}, and the panel is back where it was`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageOf(cleanUp);
      const before = await panelBox(person);
      await choose(page, person);
      await person.mayMark();
      const [, , , height] = await panelBox(person);
      assert.ok(height < before[3], `${height} of ${before[3]} pixels cover the page`);
      const { x, y } = await middle(page, "#north");
      await person.mark(x, y);
      await person.isOff("Point");
      await person.write("Wider");
      assert.equal(await person.words("Comment"), "Wider");
      await page.keyboard.press("Escape");
      await person.press("Delete unsent");
      assert.deepEqual(await valueAtLast(() => panelBox(person), before), before);
    });
  }

  for (const place of places) {
    test(`${place.name}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openLoop(cleanUp);
      const page = await open(place.path);
      const person = await personAt(page);
      await byShortcut(page);
      const { x, y } = await place.thing(page);
      await person.mark(x, y);
      await person.isOff("Point");
      const cursor = (): Promise<string> =>
        place.document(page).evaluate(() => getComputedStyle(document.body).cursor);
      assert.equal(await valueAtLast(cursor, "auto"), "auto");
    });
  }

  test("a mark made with Shift waits for the next one", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageOf(cleanUp);
    await useTool(page, person, "Point");
    const [north, south] = [await middle(page, "#north"), await middle(page, "#south")];
    await page.keyboard.down("Shift");
    await person.mark(north.x, north.y);
    await page.keyboard.up("Shift");
    await person.mark(south.x, south.y);
    await person.sees("and 1 more");
    await person.isOff("Point");
    await person.write("Both");
    await person.press("Add");
    await person.shows(["1", "1"]);
    assert.deepEqual(await person.numbers(), ["1", "1"]);
  });
});

test("a page hears nothing of the press that makes the mark", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await stageOf(cleanUp);
  await page.evaluate(() => {
    for (const type of ["mouseup", "touchend", "click"]) {
      document.addEventListener(type, () => {
        document.title += ` ${type}`;
      });
    }
  });
  const [north, south] = [await middle(page, "#north"), await middle(page, "#south")];
  const title = await page.title();
  await useTool(page, person, "Point");
  await person.mark(north.x, north.y);
  await page.keyboard.press("Escape");
  await person.seesNoLonger("Add");
  await useTool(page, person, "Point");
  await byTouch(page, [south], south);
  await person.sees("Add");
  assert.equal(await page.title(), title);
  await page.mouse.click(1, 1);
  assert.equal(await page.title(), `${title} mouseup click`);
});

test(
  "Escape before another mark keeps the comment, and its field has the focus",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageOf(cleanUp);
    const { x, y } = await middle(page, "#north");
    await useTool(page, person, "Point");
    await person.mark(x, y);
    await byShortcut(page);
    await person.mayMark();
    await page.keyboard.press("Escape");
    await person.isOff("Point");
    await person.write("Wider");
    assert.equal(await person.words("Comment"), "Wider");
  },
);

test("Escape before the mark gives back the panel and the focus", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await stageOf(cleanUp);
  const before = await panelBox(person);
  await person.goToKey("Settings");
  await page.keyboard.press("Shift+Tab");
  const focused = await person.focused();
  await byShortcut(page);
  await person.mayMark();
  await page.keyboard.press("Escape");
  await person.isOff("Point");
  assert.equal(await valueAtLast(() => person.focused(), focused), focused);
  assert.deepEqual(await valueAtLast(() => panelBox(person), before), before);
});

test("with the tool lock, a tool stays active until it is turned off", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await stageOf(cleanUp);
  await lockTool(ask);
  await useTool(page, person, "Point");
  for (const selector of ["#north", "#south"]) {
    const { x, y } = await middle(page, selector);
    await person.mark(x, y);
    await person.write("Here");
    await page.keyboard.press("Enter");
    await person.seesNoLonger("Send now");
  }
  await person.press("Point");
  await person.isOff("Point");
  assert.deepEqual(await person.numbers(), ["1", "2"]);
});

test("a panel that is set to stay keeps its size while marking", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await stageOf(cleanUp);
  await ask({ word: "set", scope: "user", name: "whileMarking", value: "stays" });
  const before = await panelBox(person);
  await useTool(page, person, "Point");
  assert.deepEqual(await panelBox(person), before);
});
