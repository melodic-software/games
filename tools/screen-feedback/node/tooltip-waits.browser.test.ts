import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { comment } from "./fixtures/stage.ts";
import { longerThanAnyWait, seenTooltip } from "./fixtures/tooltip.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Seen {
  readonly after: number;
  readonly says: string;
}
const away = { x: 5, y: 5 };
const nameMilliseconds = 700;
const explanationMilliseconds = 1500;

const controlsOf = (person: Person): Promise<(Point & { name: string })[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>("button, input, textarea")]
      .map((control) => {
        const { left, top, width, height } = control.getBoundingClientRect();
        const name = control.ariaLabel ?? control.textContent.trim();
        return { control, name, x: left + width / 2, y: top + height / 2 };
      })
      .filter(({ control, x, y }) => control.contains(root.elementFromPoint(x, y)))
      .map(({ name, x, y }) => ({ name, x, y }))
      .sort((one, other) => one.y - other.y || one.x - other.x),
  );

const recordTooltips = (person: Person): Promise<void> =>
  person.look((root) => {
    const from = performance.now();
    const seen: Seen[] = [];
    const look = (): void => {
      const says = [...root.querySelectorAll(".tip:popover-open > *")]
        .filter((line) => line.checkVisibility())
        .map(({ textContent }) => textContent)
        .join(": ");
      if (says !== (seen.at(-1)?.says ?? "")) {
        seen.push({ after: performance.now() - from, says });
      }
      requestAnimationFrame(look);
    };
    look();
    Object.assign(globalThis, { seenTooltips: seen });
  });
const recorded = (page: Page): Promise<Seen[]> =>
  page.evaluate(() => Reflect.get(globalThis, "seenTooltips"));

for (const kind of kinds) {
  suite(`the tooltips in ${kind}`, { skip: whyNot(kind), timeout: 90_000 }, () => {
    async function openPanel(cleanUp: AsyncDisposableStack) {
      const { url } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await comment(page, person, "#save");
      await person.seesKey("Send all");
      await page.mouse.move(away.x, away.y);
      const controls = await controlsOf(person);
      async function moveTo(name: string): Promise<void> {
        const control = controls.find((one) => one.name === name);
        assert.ok(control, name);
        await page.mouse.move(control.x, control.y);
      }
      return { page, person, controls, moveTo };
    }

    for (const [way, pause] of [
      ["crosses all controls in two seconds", undefined],
      ["stops for half a second at each control", 500],
    ] as const) {
      test(`no tooltip comes when the mouse ${way}`, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { page, person, controls } = await openPanel(cleanUp);
        assert.ok(controls.length > 20, `${controls.length} controls`);
        await recordTooltips(person);
        for (const { x, y } of controls) {
          await page.mouse.move(x, y);
          await page.waitForTimeout(pause ?? 2000 / controls.length);
        }
        await page.mouse.move(away.x, away.y);
        await page.waitForTimeout(longerThanAnyWait);
        assert.deepEqual(await recorded(page), []);
      });
    }

    test("a picture says its name, and after a rest what it does", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, moveTo } = await openPanel(cleanUp);
      await recordTooltips(person);
      await moveTo("Sort");
      await page.waitForTimeout(longerThanAnyWait);
      const [name, whole, ...others] = await recorded(page);
      assert.ok(name && whole);
      assert.deepEqual(others, []);
      assert.equal(name.says, "Sort");
      assert.match(whole.says, /^Sort: Number: /);
      assert.ok(name.after >= nameMilliseconds, `${name.after}`);
      assert.ok(whole.after >= explanationMilliseconds, `${whole.after}`);
    });

    test("a control with words says only what it does, after a rest", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, moveTo } = await openPanel(cleanUp);
      await recordTooltips(person);
      await moveTo("Resolved");
      await page.waitForTimeout(longerThanAnyWait);
      const [only, ...others] = await recorded(page);
      assert.ok(only);
      assert.deepEqual(others, []);
      assert.equal(only.says, "Done, declined and withdrawn");
      assert.ok(only.after >= explanationMilliseconds, `${only.after}`);
    });

    test("the mouse goes across the gap onto the tooltip, and both go together", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, moveTo } = await openPanel(cleanUp);
      await moveTo("Settings");
      assert.equal(await valueAtLast(() => seenTooltip(person), "Settings"), "Settings");
      const card = await person.look((root) => {
        const { left, top, width, height } =
          root.querySelector(".tip")?.getBoundingClientRect() ?? new DOMRect();
        return { x: left + width / 2, y: top + height / 2 };
      });
      await page.mouse.move(card.x, card.y, { steps: 20 });
      await page.waitForTimeout(longerThanAnyWait);
      assert.equal(await seenTooltip(person), "Settings");
      await page.mouse.move(away.x, away.y);
      assert.equal(await valueAtLast(() => seenTooltip(person), ""), "");
    });

    test("after a press none comes until the mouse has left", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, moveTo } = await openPanel(cleanUp);
      await moveTo("Show marks");
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(longerThanAnyWait);
      assert.equal(await seenTooltip(person), "");
      await page.mouse.move(away.x, away.y);
      await moveTo("Show marks");
      const says = "Show marks: Shows or hides all marks on the page";
      assert.equal(await valueAtLast(() => seenTooltip(person), says), says);
    });
  });
}
