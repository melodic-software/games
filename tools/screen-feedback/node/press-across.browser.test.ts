import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

type Drag = (page: Page, from: Point, to: Point) => Promise<void>;
const byMouse: Drag = async ({ mouse }, from, to) => {
  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move(to.x, to.y, { steps: 5 });
  await mouse.up();
};
const byTouch: Drag = async (page, from, to) => {
  const driver = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: Point[]) =>
    driver.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [from]);
  for (const share of [0.1, 0.4, 0.7, 1]) {
    const x = from.x + (to.x - from.x) * share;
    const y = from.y + (to.y - from.y) * share;
    await touch("touchMove", [{ x, y }]);
  }
  await touch("touchEnd", []);
};

const onPage: Point = { x: 300, y: 300 };
const tools = ["Point", "Rectangle", "Pen"];
const grip = ".grip";
const controlsOf = (person: Person, leftOut: string) =>
  person.look(
    (root, given) =>
      [...root.querySelectorAll<HTMLElement>("button, input, select, textarea, .grip")]
        .filter((one) => one.checkVisibility() && !one.matches(given))
        .flatMap((one) => {
          const { left, top, width, height } = one.getBoundingClientRect();
          const [x, y] = [left + Math.min(8, width / 2), top + height / 2];
          const isOnTop = one.contains(root.elementFromPoint(x, y));
          return isOnTop ? [{ name: one.ariaLabel ?? one.className, x, y }] : [];
        }),
    leftOut,
  );
const marksOf = (person: Person) =>
  person.look((root) => ({
    marks: root.querySelectorAll(".pin").length,
    comments: [...root.querySelectorAll(".editor")].filter((one) => one.checkVisibility()).length,
    isMarking: getComputedStyle(document.body).cursor === "crosshair",
  }));
const nothingMarked = { marks: 0, comments: 0, isMarking: true };

for (const kind of kinds) {
  suite(`a press across the edge of the tool in ${kind}`, { skip: whyNot(kind) }, () => {
    async function openPage(cleanUp: AsyncDisposableStack, hasTouch: boolean) {
      const { url } = await serveWithTool(cleanUp);
      const options = { viewport: { width: 1280, height: 800 }, hasTouch };
      const page = await (await newProfile(kind, cleanUp, options)).newPage();
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Offline");
      await page.evaluate(() => {
        const actions = [{ id: "load", title: "Load" }];
        const entries = ["One", "Two"].map((title) => ({ id: title, title, actions }));
        const lists = {
          read: () => [{ id: "levels", title: "Levels", entries }],
          act: () => Promise.resolve(),
        };
        Object.assign(globalThis, { screenFeedback: { lists } });
      });
      return { page, person };
    }
    for (const [way, drag] of [
      ["mouse", byMouse],
      ...(kind === "chromium" ? [["touch", byTouch] as const] : []),
    ] as const) {
      test(`from a control to the page by ${way}, nothing is marked`, async (t) => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person } = await openPage(cleanUp, way === "touch");
        for (const tool of tools) {
          for (const pane of ["Page actions", "Settings"]) {
            await t.test(`${tool}, ${pane}`, async () => {
              await person.press(tool);
              await person.mayMark();
              await person.press(pane);
              const controls = await controlsOf(person, grip);
              assert.ok(controls.length > 12, `${controls.length} controls`);
              for (const control of controls) {
                await drag(page, control, onPage);
                assert.deepEqual(await marksOf(person), nothingMarked, control.name);
              }
              await page.waitForTimeout(100);
              assert.deepEqual(await marksOf(person), nothingMarked);
              await person.press(pane);
              await person.press(tool);
            });
          }
        }
        await person.press("Point");
        await person.mayMark();
        const [handle] = await controlsOf(person, `:not(${grip})`);
        assert.ok(handle);
        await drag(page, handle, onPage);
        await page.waitForTimeout(100);
        assert.deepEqual(await marksOf(person), nothingMarked, "the grip");
      });

      test(`from the page to the panel by ${way}, the mark is made`, async (t) => {
        for (const tool of tools) {
          await t.test(tool, async () => {
            await using cleanUp = new AsyncDisposableStack();
            const { page, person } = await openPage(cleanUp, way === "touch");
            await person.press(tool);
            await person.mayMark();
            const control = (await controlsOf(person, grip)).find(
              ({ name }) => name === "Settings",
            );
            assert.ok(control);
            await drag(page, onPage, control);
            await person.sees("Add");
            await person.shows(["1"]);
            const { comments } = await marksOf(person);
            assert.equal(comments, 1);
            assert.equal(
              await person.look(
                (root) => root.querySelector(".settings")?.checkVisibility() ?? false,
              ),
              false,
            );
          });
        }
      });
    }
  });
}
