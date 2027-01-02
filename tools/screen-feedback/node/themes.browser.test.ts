import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { openThemes } from "./fixtures/themes-window.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

test("a slow hand reaches what a theme offers, with all motion on", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/next");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const person = await personAt(page);
  async function pressSlowly(name: string): Promise<void> {
    await person.goToKey(name);
    const { x, y } = await person.look((root) => {
      const { left, top, width, height } =
        root.activeElement?.getBoundingClientRect() ?? new DOMRect();
      return { x: left + width / 2, y: top + height / 2 };
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await setTimeout(300);
    await page.mouse.up();
  }
  await pressSlowly("Settings");
  await pressSlowly("Themes");
  await pressSlowly("More for Neutral");
  await pressSlowly("Duplicate");
  await person.sees("Saved: Neutral 2");
  await pressSlowly("Use the theme Neutral 2");
  await person.sees("Neutral 2: yours");
  const chosen = await person.look((root) =>
    [...root.querySelectorAll('.theme-key[aria-pressed="true"] .theme-name')].map(
      ({ textContent }) => textContent,
    ),
  );
  assert.deepEqual(chosen, ["Neutral 2"]);
});

test(
  "an open window follows the page from light to dark, and a change goes on",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, keeps } = await openThemes(cleanUp);
    await person.pressByKeyboard("Customize theme");
    await person.goToKey("Shadow");
    const groundsOfNeutral = () =>
      person.look((root) => {
        const parts = [root.querySelector(".theme-sample"), root.querySelector(".panel")];
        return parts.map((part) => part && getComputedStyle(part).getPropertyValue("--paint"));
      });
    assert.deepEqual(await groundsOfNeutral(), ["#f5f5f6", "#f5f5f6"]);
    await page.evaluate(() => {
      document.body.style.background = "#101418";
    });
    const dark = ["#27272a", "#27272a"];
    assert.deepEqual(await valueAtLast(groundsOfNeutral, dark), dark);
    assert.equal(await person.focused(), "Shadow");
    await page.keyboard.press("ArrowRight");
    await keeps({ shadow: 110 });
  },
);

test("a person gives the look to the repository", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person, folder } = await openThemes(cleanUp);
  await person.pressByKeyboard("Use the theme Light");
  await person.sees("Light: built-in");
  await person.pressByKeyboard("Set as repository default");
  await person.sees("This theme is the repository default now.");
  const given = JSON.parse(readFileSync(join(folder, ".screen-feedback", "settings.json"), "utf8"));
  assert.deepEqual(given, { theme: "Light" });
});

test("the main color stays while the page scrolls", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await openThemes(cleanUp);
  const accentColor = (): Promise<string> =>
    person.look((root) =>
      getComputedStyle(root.querySelector(".panel") ?? root.host).getPropertyValue("--go"),
    );
  const before = await accentColor();
  await page.evaluate(() => {
    const green = "background: #2c7a4b; color: #fff; border: 0; padding: 12px 24px";
    document.body.innerHTML = `<button style="${green}">Lend</button><div style="height: 5000px"></div>`;
  });
  const isGreen = async (): Promise<boolean> => (await accentColor()) !== before;
  assert.equal(await valueAtLast(isGreen, true), true);
  const green = await accentColor();
  await page.evaluate(() => scrollTo(0, 3000));
  await page.evaluate(() => void document.body.append("The page changes here."));
  await setTimeout(600);
  assert.equal(await accentColor(), green);
});

test("the frame of a theme card begins where the words above it begin", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person } = await openThemes(cleanUp);
  const [words, card, frame] = await person.look((root) =>
    [".themes-about", ".theme-card", '.theme-key[aria-pressed="true"]'].map(
      (place) => root.querySelector(place)?.getBoundingClientRect().x,
    ),
  );
  const spread = await person.look((root) => {
    const chosen = root.querySelector('.theme-key[aria-pressed="true"]') ?? root.host;
    return getComputedStyle(chosen).boxShadow.includes("inset");
  });
  assert.equal(card, words);
  assert.equal(frame, words);
  assert.ok(spread, "the frame is drawn inside the card");
});
