import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Target } from "../core/generated/feedback-log.ts";
import { coveredBy } from "../core/selectors.ts";
import type { Point } from "../core/shapes.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { inBrowser } from "./fixtures/stage.ts";
import {
  firstView,
  type Model,
  onScreen,
  replaceModel,
  showModel,
  startModel,
  viewNow,
} from "./fixtures/turning-model.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Comment {
  readonly text: string;
  readonly about: string;
  readonly place?: string;
  readonly details: { readonly pageState: { readonly description: string } };
  readonly target: readonly [Target];
}
const spot = [0.6, 0.3, 1] as const;
const mostPixelsOff = 2;
const nowhere = "nowhere";

const markNow = (person: Person): Promise<Point | typeof nowhere> =>
  person.look((root, none) => {
    const path = [...root.querySelectorAll(".marks .line path")].find(
      (one) => one.getAttribute("d") !== "",
    );
    const { x, y, width, height } = path?.getBoundingClientRect() ?? new DOMRect();
    return path ? { x: x + width / 2, y: y + height / 2 } : (none as "nowhere");
  }, nowhere);

async function markFollows(page: Page, person: Person): Promise<void> {
  const wanted = await onScreen(page, spot);
  const farOff = async (): Promise<number> => {
    const mark = await markNow(person);
    return mark === nowhere
      ? Number.POSITIVE_INFINITY
      : Math.hypot(mark.x - wanted.x, mark.y - wanted.y);
  };
  const isNear = async (): Promise<boolean> => (await farOff()) <= mostPixelsOff;
  assert.ok(await valueAtLast(isNear, true), `the mark is ${await farOff()} px off`);
}
const rows = (person: Person): Promise<string[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".thread :is(.words, .status)")].map((one) => one.textContent.trim()),
  );

async function commentOnDoor(page: Page, ask: Loop["ask"]) {
  const person = await personAt(page);
  await startModel(page);
  const { x, y } = await onScreen(page, spot);
  await person.press("Point");
  await person.mark(x, y);
  await person.write("Too dark");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  await person.seesNoLonger("Sending");
  const read = async (): Promise<Comment> =>
    (await ask({ word: "comments", comment: "c1" })).comment as Comment;
  return { page, person, read };
}

async function showsFarSide(page: Page, person: Person): Promise<void> {
  const showPlace = "Show the place of comment 1";
  await showModel(page, { degrees: firstView.degrees + 180 });
  await valueAtLast(() => markNow(person), nowhere);
  await person.press(showPlace);
  await valueAtLast(async () => (await markNow(person)) !== nowhere, true);
  const isStill = async (): Promise<boolean> => {
    const before = await viewNow(page);
    await page.waitForTimeout(100);
    return (await viewNow(page)).degrees === before.degrees;
  };
  await valueAtLast(isStill, true);
  await markFollows(page, person);
  const { degrees } = await viewNow(page);
  await person.press(showPlace);
  await page.waitForTimeout(200);
  assert.equal((await viewNow(page)).degrees, degrees, "what is in sight is not turned");
}

test("an agent's own window passes the anchor on a model as text", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const { page, person } = await commentOnDoor(await open("/page"), ask);
  await showModel(page, { degrees: -35 });
  await markFollows(page, person);
  await showsFarSide(page, person);
});

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`a comment on a place of a 3D model in ${kind}`, () => {
    async function commentInPage(cleanUp: AsyncDisposableStack) {
      const { url, ask } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(`${url}page`);
      return commentOnDoor(page, ask);
    }

    test("the mark stays on the place while the camera turns and comes near", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, read } = await commentInPage(cleanUp);
      const { about, target } = await read();
      assert.equal(about, "a point in #view on Left door");
      const [object] = coveredBy(target[0]).objects;
      const kept: number[] = JSON.parse(object?.anchor ?? "");
      for (const [index, one] of spot.entries()) {
        assert.ok(
          Math.abs((kept[index] ?? Number.POSITIVE_INFINITY) - one) < 0.01,
          `${kept} is the anchor`,
        );
      }
      await markFollows(page, person);
      for (const view of [{ degrees: -35 }, { degrees: 50 }, { distance: 4 }, { distance: 12 }]) {
        await showModel(page, view);
        await markFollows(page, person);
      }
    });

    test("a place on the far side is out of sight and not unsure", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, read } = await commentInPage(cleanUp);
      await markFollows(page, person);
      await showModel(page, { degrees: firstView.degrees + 180 });
      assert.equal(await valueAtLast(() => markNow(person), nowhere), nowhere);
      assert.deepEqual(await rows(person), ["Left door Too dark", "Sent"]);
      assert.equal((await read()).place, undefined);
      await showModel(page, firstView);
      await markFollows(page, person);
    });

    test("who asks for a place on the far side sees the model turn to it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await commentInPage(cleanUp);
      await showsFarSide(page, person);
    });

    test("in each frame of a moving camera the mark is on its place", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await commentInPage(cleanUp);
      await markFollows(page, person);
      const farOff = await person.look(async (root, at) => {
        const { model } = globalThis as unknown as { model: Model };
        const all: number[] = [];
        const start = performance.now();
        for (let now = start; now < start + 1000; now = performance.now()) {
          requestAnimationFrame(() =>
            model.show({ degrees: 20 + 40 * Math.sin((now - start) / 160) }),
          );
          await new Promise(requestAnimationFrame);
          const path = [...root.querySelectorAll(".marks .line path")].find(
            (one) => one.getAttribute("d") !== "",
          );
          const { x, y, width, height } = path?.getBoundingClientRect() ?? new DOMRect();
          const wanted = model.onScreen(at);
          all.push(Math.hypot(x + width / 2 - wanted.x, y + height / 2 - wanted.y));
        }
        return all;
      }, spot);
      assert.ok(farOff.length > 10, `${farOff.length} frames`);
      assert.ok(Math.max(...farOff) <= mostPixelsOff, `${Math.max(...farOff)} px off`);
    });

    test("a comment on a part that a new version lacks can still be read", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, read } = await commentInPage(cleanUp);
      await replaceModel(page, 2, "Left door");
      await person.sees("Its place is not sure");
      assert.deepEqual((await rows(person)).slice(0, 1), ["Left door Too dark"]);
      const { text, about, details } = await read();
      assert.deepEqual(
        { text, about, version: details.pageState.description },
        { text: "Too dark", about: "a point in #view on Left door", version: "Wagon, version 1" },
      );
    });
  });
}
