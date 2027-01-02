import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Person } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { inBrowser, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const states = ["Open", "Late", "Packed", "Open"];
const orders = `<style>
  body { margin: 0; padding: 20px } header { display: flex; justify-content: space-between }
  table { width: 100% } td, th { text-align: start; padding: 8px 6px }
  .tag { padding: 2px 8px; border: 1px solid #888; border-radius: 9px }
  @media (max-width: 600px) { header { flex-wrap: wrap } .weight { display: none } }
</style>
<header><div><h1>Orders</h1><p>24 open</p></div><div><button id="new">New order</button></div></header>
<table><tbody>${states
  .map(
    (state, row) =>
      `<tr><td><a href="#">QD-${row}</a></td><td>Harbor</td><td class="weight">0.8 kg</td><td><span class="tag">${state}</span></td></tr>`,
  )
  .join("")}</tbody></table>`;

interface Sides {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
async function boxOf(page: Page, selectors: readonly string[]): Promise<Sides> {
  const boxes = await page.evaluate(
    (all) =>
      all.map((one) => {
        const { left, top, right, bottom } =
          document.querySelector(one)?.getBoundingClientRect() ?? new DOMRect();
        return { left, top, right, bottom };
      }),
    selectors,
  );
  return {
    left: Math.min(...boxes.map(({ left }) => left)),
    top: Math.min(...boxes.map(({ top }) => top)),
    right: Math.max(...boxes.map(({ right }) => right)),
    bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
}
const marksNow = (person: Person): Promise<Sides[]> =>
  person.look((root) =>
    [...root.querySelectorAll<SVGGraphicsElement>(".mark .ink")].map((ink) => {
      const { x, y, width, height } = ink.getBBox();
      return { left: x, top: y, right: x + width, bottom: y + height };
    }),
  );
const marginsOf = (outer: Sides, inner: Sides): number[] =>
  [
    inner.left - outer.left,
    inner.top - outer.top,
    outer.right - inner.right,
    outer.bottom - inner.bottom,
  ].map(Math.round);
const row = (number: number): string => `tr:nth-child(${number}) .tag`;

suite("a shape belongs to what it surrounds", { concurrency: 2 }, () => {
  test("it is named after the things, for the person and for the agent", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, orders);
    const cases = [
      { tool: "Ellipse", things: ["#new"], says: "New order" },
      { tool: "Point", things: [row(1), row(2)], says: "Open, Late" },
      { tool: "Pen", things: [row(3)], says: "Packed" },
    ];
    for (const { tool, things, says } of cases) {
      const { left, top, right, bottom } = await boxOf(page, things);
      const corners: Point[] = [
        { x: left - 9, y: top - 6 },
        { x: right + 9, y: top - 6 },
        { x: right + 9, y: bottom + 6 },
      ];
      await useTool(page, person, tool);
      await byMouse(page, corners, nowhere);
      await person.sees(`${says}\n`);
      await person.write("Here");
      await page.keyboard.press("Enter");
      await person.seesNoLonger("Send now");
      await page.keyboard.press("Escape");
      await person.isOff(tool);
    }
    await person.press("Send all");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    assert.deepEqual(
      comments.map(({ about }: { about: string }) => about),
      [
        'an ellipse around #new, "[New order]"',
        'a rectangle around html > body > table > tbody > tr:nth-of-type(1) > td:nth-of-type(4) > span, "QD-0 Harbor 0.8 kg [Open]" and html > body > table > tbody > tr:nth-of-type(2) > td:nth-of-type(4) > span, "QD-1 Harbor 0.8 kg [Late]", in html > body > table',
        'a drawing around html > body > table > tbody > tr:nth-of-type(3) > td:nth-of-type(4) > span, "QD-2 Harbor 0.8 kg [Packed]"',
      ],
    );
  });

  test(
    "just inside the edge of a card it is about the card, not its parts",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageWith(
        cleanUp,
        `<section id="card" style="width: 300px; padding: 30px; border: 1px solid">
        <h2>Bay 1</h2><p>Free until noon</p>
      </section>`,
      );
      const { left, top, right, bottom } = await boxOf(page, ["#card"]);
      await useTool(page, person, "Point");
      const corners = [
        { x: left + 6, y: top + 6 },
        { x: right - 6, y: bottom - 6 },
      ];
      await byMouse(page, corners, nowhere);
      await person.sees("Bay 1 Free until noon");
      await person.write("Wider");
      await page.keyboard.press("Control+Enter");
      const [{ comments }] = (await ask({ word: "listen" })).batches;
      assert.equal(comments[0].about, 'a rectangle around #card, "[Bay 1 Free until noon]"');
    },
  );

  test("it belongs to the page when it surrounds nothing", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, orders);
    const empty = [
      { x: 300, y: 500 },
      { x: 420, y: 600 },
    ];
    await useTool(page, person, "Point");
    await byMouse(page, empty, nowhere);
    await person.sees("A part of the page");
    await person.write("A picture here");
    await page.keyboard.press("Control+Enter");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    assert.match(comments[0].about, /^a rectangle in html\b/);
  });

  test("it stays around them, with its margins, at every width", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, orders);
    const marked = [["#new"], [row(1), row(2)]];
    const margins = [12, 8, 12, 8];
    for (const things of marked) {
      await useTool(page, person, "Point");
      const { left, top, right, bottom } = await boxOf(page, things);
      const corners = [
        { x: Math.round(left) - 12, y: Math.round(top) - 8 },
        { x: Math.round(right) + 12, y: Math.round(bottom) + 8 },
      ];
      await byMouse(page, corners, nowhere);
      await person.sees("Add");
      await person.write("Here");
      await page.keyboard.press("Enter");
      await person.seesNoLonger("Send now");
    }
    for (const width of [1500, 1100, 760, 601, 600, 480, 390, 320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const areKept = async (): Promise<boolean> => {
        const shapes = await marksNow(person);
        const all = await Promise.all(marked.map((things) => boxOf(page, things)));
        return shapes.every((shape, at) =>
          marginsOf(shape, all[at] ?? shape).every(
            (margin, side) => Math.abs(margin - (margins[side] ?? 0)) <= 1,
          ),
        );
      };
      assert.equal(await valueAtLast(areKept, true), true, `${width} px`);
      assert.equal((await marksNow(person)).length, marked.length);
    }
  });

  test("it is not sure of its place when one of the things is gone", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, orders);
    const { left, top, right, bottom } = await boxOf(page, [row(1), row(2)]);
    await useTool(page, person, "Ellipse");
    await byMouse(
      page,
      [
        { x: left - 15, y: top - 15 },
        { x: right + 15, y: bottom + 15 },
      ],
      nowhere,
    );
    await person.sees("Open, Late");
    await person.write("Same look");
    await page.keyboard.press("Enter");
    await person.shows(["1"]);
    await page.evaluate(() => document.querySelector("tr:nth-child(2)")?.remove());
    await person.sees("Its place is uncertain");
    assert.deepEqual(await valueAtLast(person.numbers, []), []);
  });
});
