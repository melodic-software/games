import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

async function openThemes(cleanUp: AsyncDisposableStack) {
  const { open, run, personFile } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await person.press("Themes");
  await person.sees("Neutral: ready-made");
  const file = async (): Promise<unknown> =>
    existsSync(personFile) ? JSON.parse(readFileSync(personFile, "utf8")) : {};
  return {
    page,
    person,
    run,
    themeFile: (name: string) => join(dirname(personFile), "themes", name),
    async keeps(wanted: unknown): Promise<void> {
      assert.deepEqual(await valueAtLast(file, wanted), wanted);
    },
  };
}
async function openAnother(page: Page): Promise<{ page: Page; person: Person }> {
  const popup = page.context().waitForEvent("page");
  await page.evaluate(() => void window.open(location.href));
  const other = await popup;
  await other.waitForSelector("[data-screen-feedback]");
  const person = await personAt(other);
  await person.press("Themes");
  return { page: other, person };
}
const ground = (person: Person): Promise<string> =>
  person.look((root) =>
    getComputedStyle(root.querySelector(".panel") ?? root.host).getPropertyValue("--paint"),
  );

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
  await person.pressByKeyboard("Edit look");
  await person.goToKey("Find a value");
  await person.write("depth");
  await page.keyboard.press("Escape");
  assert.equal(await person.words("Find a value"), "");
  await person.pressByKeyboard("Changed");
  await person.sees("Nothing is changed");
  await page.keyboard.press("Escape");
  await person.goToKey("Shadow");
  await person.sees("Neutral: ready-made");
  await page.keyboard.press("Escape");
  await person.seesNoLonger("Neutral: ready-made");
  assert.match(await person.focused(), /^Themes/);
});

test("another tab changes the theme under an open editor", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, keeps } = await openThemes(cleanUp);
  await person.pressByKeyboard("Edit look");
  await person.goToKey("Find a value");
  await person.write("shadow");
  await person.goToKey("Shadow");
  const other = await openAnother(page);
  await other.person.pressByKeyboard("Use the theme Dark green");
  await page.bringToFront();
  await person.sees("Dark green: ready-made");
  assert.equal(await person.words("Find a value"), "shadow");
  assert.equal(await person.focused(), "Shadow");
  await page.keyboard.press("ArrowRight");
  await keeps({ theme: "Dark green", shadow: 160 });
  await other.person.sees("changed by you: 1");
});

test("a theme is deleted while another tab wears, edits and renames it", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, themeFile, keeps } = await openThemes(cleanUp);
  await person.pressByKeyboard("Use the theme Light");
  await person.sees("Light: ready-made");
  await person.pressByKeyboard("Save as");
  await page.keyboard.press("Enter");
  await person.sees("My light: yours");
  const other = await openAnother(page);
  await other.person.pressByKeyboard("Edit look");
  await other.person.pressByKeyboard("More for My light");
  await other.person.pressByKeyboard("Rename");
  rmSync(themeFile("my-light.json"));
  await other.person.sees("Neutral: ready-made");
  await person.sees("Neutral: ready-made");
  await other.person.goToKey("Name of the theme");
  await other.page.keyboard.press("Enter");
  await other.person.sees('There is no theme "My light"');
  await other.page.keyboard.press("Escape");
  await other.person.goToKey("Shadow");
  await other.page.keyboard.press("ArrowRight");
  await other.person.sees("changed by you: 1");
  await person.pressByKeyboard("Use the theme Light");
  await keeps({ theme: "Light" });
});

test("the page turns dark while a value is changed", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, keeps } = await openThemes(cleanUp);
  await page.emulateMedia({ colorScheme: "light" });
  await person.pressByKeyboard("Edit look");
  await person.goToKey("Shadow");
  const before = await ground(person);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => {
    document.documentElement.style.background = "#101214";
    document.body.style.background = "#101214";
  });
  assert.equal(await valueAtLast(async () => (await ground(person)) !== before, true), true);
  assert.equal(await person.focused(), "Shadow");
  await page.keyboard.press("ArrowRight");
  await keeps({ shadow: 110 });
});

const unseenStops = async (person: Person): Promise<string[]> =>
  await person.look(async (root) => {
    const window = root.querySelector(".settings:not([hidden])");
    const stops = [
      ...(window?.querySelectorAll<HTMLElement>("button, input, [tabindex='0']") ?? []),
    ];
    const covered: string[] = [];
    for (const stop of stops.filter((one) => one.checkVisibility() && one.tabIndex >= 0)) {
      stop.focus();
      await new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen)));
      const { x, y, width, height } = stop.getBoundingClientRect();
      const top = root.elementFromPoint(x + width / 2, y + height / 2);
      if (!(stop.contains(top) || top?.contains(stop))) {
        covered.push(stop.ariaLabel ?? stop.textContent);
      }
    }
    return covered;
  });
for (const [name, size] of [
  ["zoom 200 %", { width: 640, height: 360 }],
  ["a phone", { width: 390, height: 844 }],
] as const) {
  test(`with ${name} nothing that has the keyboard is covered`, inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openThemes(cleanUp);
    await page.setViewportSize(size);
    await person.pressByKeyboard("Edit look");
    await person.pressByKeyboard("Compare");
    await person.sees("Both are the same");
    assert.deepEqual(await unseenStops(person), []);
    const isTooWide = await person.look((root) =>
      [...root.querySelectorAll(".desk, .foldable, .settings")].some(
        (one) => one.checkVisibility() && one.scrollWidth > one.clientWidth + 1,
      ),
    );
    assert.equal(isTooWide, false);
  });
}

test("with forced colors the chosen theme still stands out", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await openThemes(cleanUp);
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
});

test(
  "the cards stand in two columns, and in one row where the window is wide",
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
    assert.deepEqual(await rowsAt("1100px"), [6]);
    assert.deepEqual(await rowsAt("2400px"), [6]);
  },
);
