import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { boxAround, cornersOf, type Point } from "../core/shapes.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { inBrowser, useTool } from "./fixtures/stage.ts";
import {
  firstView,
  onScreen,
  type Spot,
  showModel,
  spotAt,
  startModel,
  type View,
} from "./fixtures/turning-model.ts";
import { lastValue, valueAtLast } from "./fixtures/value-at-last.ts";

const mostPixelsOff = 2;
const [from, over, to]: readonly [Spot, Spot, Spot] = [
  [-0.6, 0.4, 1],
  [0, -0.3, 1],
  [0.5, 0.2, 1],
];
const views: readonly Partial<View>[] = [
  { degrees: -35 },
  { degrees: 45, distance: 4 },
  { degrees: 5, distance: 11 },
];
const boxOf = (points: readonly Point[]): readonly Point[] => {
  const { x, y, width, height } = boxAround(points);
  return cornersOf({ x, y }, { x: x + width, y: y + height });
};
const ends = (points: readonly Point[]): readonly Point[] => [
  ...points.slice(0, 1),
  ...points.slice(-1),
];
const corners = (points: readonly Point[]): readonly Point[] => {
  const [first = { x: 0, y: 0 }, last = first] = ends(points);
  return cornersOf(first, last);
};
const same = (points: readonly Point[]): readonly Point[] => points;
interface Drawing {
  readonly tool: string;
  readonly about: string;
  readonly pointsOf: (stroke: readonly Point[]) => readonly Point[];
  readonly shown: (points: readonly Point[]) => readonly Point[];
}
const rectangle: Drawing = {
  tool: "Rectangle",
  about: "a rectangle in #view on Left door",
  pointsOf: corners,
  shown: same,
};
const drawings: readonly Drawing[] = [
  rectangle,
  { ...rectangle, tool: "Ellipse", about: "an ellipse in #view on Left door", shown: boxOf },
  { tool: "Pen", about: "a drawing in #view on Left door", pointsOf: same, shown: same },
  {
    tool: "Arrow",
    about: "an arrow from #view on Left door to #view on Left door",
    pointsOf: ends,
    shown: same,
  },
];

async function pointsNow(person: Person): Promise<readonly Point[]> {
  const path = await person.look((root) =>
    [...root.querySelectorAll(".marks .line path")]
      .map((one) => one.getAttribute("d") ?? "")
      .find(Boolean),
  );
  const [line = ""] = (path ?? "").split(/(?<=\d)M/);
  const ellipse = /^M(\S+) (\S+)a(\S+) (\S+) /.exec(line)?.slice(1).map(Number);
  if (ellipse) {
    const [x = 0, y = 0, rx = 0, ry = 0] = ellipse;
    return cornersOf({ x, y: y - ry }, { x: x + 2 * rx, y: y + ry });
  }
  return [...line.matchAll(/[ML](-?\d+) (-?\d+)/g)].map(([, x, y]) => ({
    x: Number(x),
    y: Number(y),
  }));
}
function farOff(now: readonly Point[], wanted: readonly Point[]): number {
  const away = wanted.map(({ x, y }, index) => {
    const { x: atX, y: atY } = now[index] ?? { x: Number.NaN, y: Number.NaN };
    return Math.hypot(atX - x, atY - y);
  });
  return now.length === wanted.length && !away.some(Number.isNaN)
    ? Math.max(...away)
    : Number.POSITIVE_INFINITY;
}
async function isAt(person: Person, wanted: readonly Point[], when: string): Promise<void> {
  const off = async (): Promise<number> => farOff(await pointsNow(person), wanted);
  const isNear = await lastValue(async () => (await off()) <= mostPixelsOff, true);
  assert.ok(isNear, `${when}: ${await off()} px off`);
}
async function byMouse({ mouse }: Page, [first, ...others]: readonly Point[]): Promise<void> {
  if (first) {
    await mouse.move(first.x, first.y);
    await mouse.down();
    for (const { x, y } of others) {
      await mouse.move(x, y);
    }
    await mouse.up();
  }
}
const spotsUnder = async (page: Page, points: readonly Point[]): Promise<readonly Spot[]> => {
  const spots = await Promise.all(points.map((point) => spotAt(page, point)));
  const found = spots.filter((spot) => spot !== undefined);
  assert.equal(found.length, points.length, "the shape is drawn on the model");
  return found;
};
const shownAt = (page: Page, spots: readonly Spot[]): Promise<readonly Point[]> =>
  Promise.all(spots.map((spot) => onScreen(page, spot)));
const inWholePixels = ({ x, y }: Point): Point => ({ x: Math.round(x), y: Math.round(y) });

async function drawOnDoor(page: Page, person: Person, { tool, pointsOf }: Drawing) {
  const stroke = (await shownAt(page, [from, over, to])).map(inWholePixels);
  const spots = await spotsUnder(page, pointsOf(stroke));
  await useTool(page, person, tool);
  await byMouse(page, stroke);
  await person.sees("Add");
  return spots;
}

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`a shape drawn on a 3D model in ${kind}`, () => {
    async function personAtModel(cleanUp: AsyncDisposableStack) {
      const { url, ask } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await startModel(page);
      return { page, person, ask };
    }

    for (const drawing of drawings) {
      test(`${drawing.tool}: it follows the camera as it turns and zooms`, here, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person, ask } = await personAtModel(cleanUp);
        const spots = await drawOnDoor(page, person, drawing);
        await person.write("Too dark");
        await page.keyboard.press("Control+Enter");
        await person.sees("Sent");
        await person.seesNoLonger("Sending");
        const { comment } = (await ask({ word: "comments", comment: "c1" })) as {
          readonly comment: { readonly about: string };
        };
        assert.equal(comment.about, drawing.about);
        for (const view of [{}, ...views]) {
          await showModel(page, view);
          const wanted = drawing.shown(await shownAt(page, spots));
          await isAt(person, wanted, JSON.stringify(view));
        }
        await showModel(page, { degrees: firstView.degrees + 180 });
        assert.deepEqual(await valueAtLast(() => pointsNow(person), []), [], "on the far side");
      });
    }
  });
}

suite("a shape on a 3D model", () => {
  async function personAtModel(cleanUp: AsyncDisposableStack) {
    const { url } = await serveWithTool(cleanUp);
    const [kind] = kinds;
    assert.ok(kind);
    const page = await (await newProfile(kind, cleanUp)).newPage();
    await page.goto(`${url}page`);
    const person = await personAt(page);
    await startModel(page);
    return { page, person };
  }

  test("a rectangle whose corners lie beside the model follows too", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await personAtModel(cleanUp);
    await showModel(page, { degrees: 0 });
    const door: readonly Spot[] = [
      [-1.5, 0.7, 1],
      [1.5, -0.7, 1],
    ];
    const [first, last] = (await shownAt(page, door)).map(inWholePixels);
    assert.ok(first && last);
    const margin = 20;
    const stroke = [
      { x: first.x - margin, y: first.y - margin },
      { x: last.x + margin, y: last.y + margin },
    ];
    assert.equal(await spotAt(page, stroke[0] ?? first), undefined, "a corner is on the model");
    await useTool(page, person, "Rectangle");
    await byMouse(page, stroke);
    await person.sees("Add");
    await isAt(person, corners(stroke), "as drawn");
    await showModel(page, { distance: 9 });
    const [firstNow, lastNow] = await shownAt(page, door);
    assert.ok(firstNow && lastNow);
    const scale = (lastNow.x - firstNow.x) / (last.x - first.x);
    const wanted = corners([
      { x: firstNow.x - margin * scale, y: firstNow.y - margin * scale },
      { x: lastNow.x + margin * scale, y: lastNow.y + margin * scale },
    ]);
    await isAt(person, wanted, "from far away");
  });

  test("a rectangle that was moved afterwards follows from its new place", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await personAtModel(cleanUp);
    await drawOnDoor(page, person, rectangle);
    const before = await pointsNow(person);
    await person.look((root) => root.querySelector<HTMLElement>(".handle.whole")?.focus());
    await page.keyboard.press("Shift+ArrowRight");
    const moved = before.map(({ x, y }) => ({ x: x + 10, y }));
    await isAt(person, moved, "moved by hand");
    const spots = await spotsUnder(page, moved);
    for (const view of views) {
      await showModel(page, view);
      await isAt(person, await shownAt(page, spots), JSON.stringify(view));
    }
  });
});
