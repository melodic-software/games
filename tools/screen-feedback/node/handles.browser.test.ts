import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Size } from "../core/shapes.ts";
import { about, inBrowser, seen, stageAt } from "./fixtures/callouts.ts";
import type { Person } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { cards, stageWith, useTool } from "./fixtures/stage.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const wide = [
  { x: 300, y: 420 },
  { x: 460, y: 510 },
];
const cornersOf = (person: Person): Promise<readonly [Point, Point]> =>
  person.look((root) => {
    const [first = { x: 0, y: 0 }, last = { x: 0, y: 0 }] = [".top-left", ".bottom-right"].map(
      (corner) => {
        const { x, y, width, height } =
          root.querySelector(`.handle${corner}`)?.getBoundingClientRect() ?? new DOMRect();
        return { x: x + width / 2, y: y + height / 2 };
      },
    );
    return [first, last];
  });
const sizeOfMark = (person: Person): Promise<Size> =>
  person.look((root) => {
    const { width, height } =
      root.querySelector<SVGGraphicsElement>(".mark .ink")?.getBBox() ?? new DOMRect();
    return { width: Math.round(width), height: Math.round(height) };
  });
async function drawWide(page: Page, person: Person): Promise<void> {
  await useTool(page, person, "Ellipse");
  await byMouse(page, wide, nowhere);
  await person.sees("Add");
  await person.write("Too wide");
}

suite("handles", { concurrency: 3 }, () => {
  test("a mark that is made larger over a callout names it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, showCallouts, ask } = await stageAt(cleanUp, "/next");
    await showCallouts(about("h1", "Too large"));
    await person.sees("Too large");
    const [card] = (await seen(person)).cards;
    assert.ok(card);
    const [right, below] = [card.x + card.width, card.y + card.height];
    await useTool(page, person, "Ellipse");
    await byMouse(
      page,
      [
        { x: right + 60, y: below + 60 },
        { x: right + 20, y: below + 20 },
      ],
      nowhere,
    );
    await person.sees("Add");
    await person.write("Why?");
    const [corner] = await cornersOf(person);
    await byMouse(page, [corner, { x: card.x - 8, y: card.y - 8 }], nowhere);
    await person.press("Send all");
    await person.seesNoLonger("Not sent");
    const { comments } = await ask({ word: "comments" });
    assert.match(comments[0].about, /^an ellipse .* over your callout "Too large\nChange it"$/s);
  });

  test("after a double click on a handle the mark does not follow", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    await drawWide(page, person);
    const [, { x, y }] = await cornersOf(person);
    await page.mouse.dblclick(x, y);
    await page.mouse.move(x + 50, y + 40);
    assert.deepEqual(await sizeOfMark(person), { width: 160, height: 90 });
    await byMouse(
      page,
      [
        { x, y },
        { x: x + 50, y: y + 40 },
      ],
      nowhere,
    );
    assert.deepEqual(await sizeOfMark(person), { width: 210, height: 130 });
  });
});
