import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";

import type { Page } from "playwright-core";

import type { Person } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { openThemes } from "./fixtures/themes-window.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

test("Escape goes back one step at a time, and closes the window last", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await openThemes(cleanUp);
  await person.pressByKeyboard("More for Light");
  await person.sees("Duplicate");
  await page.keyboard.press("Escape");
  await person.seesNoLonger("Duplicate");
  assert.equal(await person.focused(), "More for Light");
  await person.pressByKeyboard("Save as");
  await person.seesNoLonger("Duplicate");
  assert.equal(await person.words("Name of the theme"), "My neutral");
  await page.keyboard.press("Escape");
  await person.seesNoKey("Name of the theme");
  assert.match(await person.focused(), /^Save as/);
  await person.pressByKeyboard("Customize theme");
  await person.goToKey("Find a value");
  await person.write("depth");
  await page.keyboard.press("Escape");
  assert.equal(await person.words("Find a value"), "");
  await person.goToKey("Shadow");
  await page.keyboard.press("ArrowRight");
  await person.pressByKeyboard("Changed");
  await person.seesNoLonger("Opacity");
  await page.keyboard.press("Escape");
  await person.sees("Opacity");
  await person.goToKey("Shadow");
  await person.sees("Neutral: built-in");
  await page.keyboard.press("Escape");
  await person.seesNoLonger("Neutral: built-in");
  assert.match(await person.focused(), /^Settings/);
});

test(
  "the values are in sight when they open, and a slider while the text grows",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, keeps } = await openThemes(cleanUp);
    for (const size of [
      { width: 390, height: 844 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(size);
      await person.pressByKeyboard("Customize theme");
      const seen = await person.look((root) =>
        [...root.querySelectorAll(".settings:not([hidden]) .settings-list .row-name")]
          .slice(0, 5)
          .filter((one) => {
            const { x, y, height } = one.getBoundingClientRect();
            return one.contains(root.elementFromPoint(x + 3, y + height / 2));
          })
          .map(({ textContent }) => textContent),
      );
      const wanted = ["Colors from", "Light or dark", "Page color", "Accent color", "Panel"];
      assert.deepEqual(seen, wanted, String(size.width));
      await person.pressByKeyboard("Customize theme");
    }
    await person.goToKey("More for High contrast");
    const scrolledDown = (): Promise<number | undefined> =>
      person.look(
        (root) => root.querySelector(".settings:not([hidden]) > .settings-body")?.scrollTop,
      );
    assert.notEqual(await scrolledDown(), 0);
    await person.press("Settings");
    await person.press("Settings");
    assert.equal(await scrolledDown(), 0);
    const startsOfActs = await person.look((root) => {
      const acts = [...root.querySelectorAll(".settings-acts > *")];
      return acts
        .filter((act) => act.checkVisibility())
        .map((act) => act.getBoundingClientRect().x);
    });
    assert.ok(startsOfActs.length > 2);
    assert.equal(new Set(startsOfActs).size, 1, startsOfActs.join());
    await person.press("Themes");
    assert.equal(await scrolledDown(), 0, "a window starts at its top again");
    await person.pressByKeyboard("Customize theme");
    await person.goToKey("Text size");
    const box = () =>
      person.look((root) => {
        const { x, y, width, height } =
          root.activeElement?.getBoundingClientRect() ?? new DOMRect();
        return { x, y: y + height / 2, width, isInWindow: y > 0 && y + height < innerHeight };
      });
    const { x, y, width } = await box();
    await page.mouse.move(x + 0.25 * width, y);
    await page.mouse.down();
    await page.mouse.move(x + 0.98 * width, y);
    await keeps({ textSize: 160 });
    const isInWindow = async (): Promise<boolean> => (await box()).isInWindow;
    assert.equal(await valueAtLast(isInWindow, true), true);
    await page.mouse.up();
  },
);

test("another tab changes the theme under an open editor", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, keeps, openAnother } = await openThemes(cleanUp);
  await person.pressByKeyboard("Customize theme");
  await person.goToKey("Find a value");
  await person.write("shadow");
  await person.goToKey("Shadow");
  const other = await openAnother();
  await other.person.pressByKeyboard("Use the theme Dark green");
  await page.bringToFront();
  await person.sees("Dark green: built-in");
  assert.equal(await person.words("Find a value"), "shadow");
  assert.equal(await person.focused(), "Shadow");
  await page.keyboard.press("ArrowRight");
  await keeps({ theme: "Dark green", shadow: 160 });
  await other.person.sees("changed by you: 1");
});

test("a theme is deleted while another tab wears, edits and renames it", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person, page, themeFile, keeps, openAnother } = await openThemes(cleanUp);
  await person.pressByKeyboard("Use the theme Light");
  await person.sees("Light: built-in");
  await person.pressByKeyboard("Save as");
  await page.keyboard.press("Enter");
  await person.sees("My light: yours");
  const other = await openAnother();
  await other.person.pressByKeyboard("Customize theme");
  await other.person.pressByKeyboard("More for My light");
  await other.person.pressByKeyboard("Rename");
  rmSync(themeFile("my-light.json"));
  await other.person.sees("Neutral: built-in");
  await person.sees("Neutral: built-in");
  await other.person.goToKey("Name of the theme");
  await other.page.keyboard.press("Enter");
  await other.person.sees('There is no theme "My light"');
  assert.equal(await other.person.words("Name of the theme"), "My light");
  await other.page.keyboard.press("Escape");
  await other.person.goToKey("Shadow");
  await other.page.keyboard.press("ArrowRight");
  await other.person.sees("changed by you: 1");
  await person.pressByKeyboard("Use the theme Light");
  await keeps({ theme: "Light" });
});

async function unseenStops({ page, person }: { page: Page; person: Person }): Promise<string[]> {
  const unseen: string[] = [];
  await person.goToKey("Use the theme Neutral");
  for (let isInside = true, last = ""; isInside; ) {
    const { name, isSeen } = await person.look((root) => {
      const held = root.activeElement;
      const stop = held?.closest(".lever, .number-window") ?? held;
      const { x, y, width, height } = stop?.getBoundingClientRect() ?? new DOMRect();
      const isSeenAt = (down: number): boolean => {
        const top = root.elementFromPoint(x + width / 2, y + down);
        return Boolean(stop?.contains(top) || top?.contains(stop ?? null));
      };
      return {
        name: held?.closest(".settings") ? (held.ariaLabel ?? held.textContent) : undefined,
        isSeen: [3, height / 2, height - 3].every(isSeenAt),
      };
    });
    isInside = name !== undefined;
    last = name ?? last;
    if (isInside && !isSeen) {
      unseen.push(last);
    }
    if (isInside) {
      await page.keyboard.press("Tab");
    } else {
      assert.match(last, /^Compare/);
    }
  }
  return unseen;
}
test(
  "on a phone and with zoom 200 % nothing that has the keyboard is covered",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openThemes(cleanUp);
    await person.pressByKeyboard("Customize theme");
    await person.pressByKeyboard("Compare");
    await person.sees("Both are the same");
    for (const size of [
      { width: 640, height: 360 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size);
      assert.deepEqual(await unseenStops({ page, person }), [], String(size.width));
      const isTooWide = await person.look((root) =>
        [...root.querySelectorAll(".desk, .collapsible, .settings-body")].some(
          (one) =>
            getComputedStyle(one).overflowY === "auto" && one.scrollWidth > one.clientWidth + 1,
        ),
      );
      assert.equal(isTooWide, false, String(size.width));
    }
  },
);

test(
  "the cards fit the width, and with forced colors the chosen one stands out",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openThemes(cleanUp);
    await page.setViewportSize({ width: 2560, height: 1000 });
    const rowsAt = (width: string): Promise<number[]> =>
      person.look((root, wide) => {
        const desk = root.querySelector<HTMLElement>(".desk");
        if (desk) {
          desk.style.width = wide;
        }
        const tops = [...root.querySelectorAll(".theme-card")].map(
          (one) => one.getBoundingClientRect().top,
        );
        const rows = Map.groupBy(tops, (top) => Math.round(top));
        return [...rows.values()].map(({ length }) => length);
      }, width);
    assert.deepEqual(await rowsAt("380px"), [2, 2, 2]);
    const { keysAtRight, weights } = await person.look((root) => {
      const edgesOf = (one: Element | null | undefined): DOMRect =>
        one?.getBoundingClientRect() ?? new DOMRect();
      const lines = [...root.querySelectorAll(".theme-sample-line:has(.cap)")];
      return {
        keysAtRight: lines.every((line) => {
          const [first, last] = [line.firstElementChild, line.lastElementChild].map(edgesOf);
          const { left, right } = edgesOf(line);
          return (first?.left ?? 0) > left + 1 && Math.abs((last?.right ?? 0) - right) < 1;
        }),
        weights: new Set(
          [...root.querySelectorAll(".theme-name")].map((one) => getComputedStyle(one).fontWeight),
        ).size,
      };
    });
    assert.equal(keysAtRight, true, "the keys of a sample stand at its right");
    assert.equal(weights, 1, "each name is as heavy as the others");
    assert.deepEqual(await rowsAt("1100px"), [6]);
    assert.deepEqual(await rowsAt("2400px"), [6]);
    await page.emulateMedia({ forcedColors: "active" });
    const [chosen, others] = await person.look((root) => {
      const ofName = (isChosen: boolean): string[] =>
        [...root.querySelectorAll(`.theme-key[aria-pressed="${isChosen}"] .theme-name`)].map(
          (one) => getComputedStyle(one).backgroundColor,
        );
      return [ofName(true), ofName(false)];
    });
    assert.equal(chosen?.length, 1);
    assert.equal(others?.includes(chosen?.[0] ?? ""), false);
    const [ofName, ofKey] = await person.look((root) =>
      [".theme-name", ".quiet"].map((part) => {
        const box = root.querySelector(`.theme-card ${part}`)?.getBoundingClientRect();
        return [Math.round(box?.top ?? 0), Math.round(box?.bottom ?? 0)];
      }),
    );
    assert.deepEqual(ofKey, ofName, "the key stands in the row of the name");
    await person.pressByKeyboard("Customize theme");
    const { ground, samples, swatch } = await person.look((root) => {
      const grounds = (selector: string): string[] =>
        [...root.querySelectorAll(selector)].map((one) => getComputedStyle(one).backgroundColor);
      const [ground] = grounds(".desk");
      const [swatch] = grounds(".swatch-paint");
      return { ground, samples: new Set(grounds(".theme-sample")).size, swatch };
    });
    assert.match(ground ?? "", /^rgb\(/, "nothing of the page shows through");
    assert.ok(samples > 2, "each sample has its own colors");
    assert.equal(swatch, "rgb(245, 245, 246)");
  },
);
