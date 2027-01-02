import assert from "node:assert/strict";
import { test } from "node:test";

import { type Driven, drivenAt, marked } from "./fixtures/acceptance.ts";
import { type Box, faultsOfRing, type Picture, ringOf } from "./fixtures/acceptance-pixels.ts";
import { pictureIn } from "./fixtures/acceptance-png.ts";
import { faultsSeen } from "./fixtures/acceptance-seen.ts";

const has = (root: ShadowRoot, words: string): HTMLElement => {
  const one = [...root.querySelectorAll<HTMLElement>("button")].find(
    (key) => key.checkVisibility() && (key.ariaLabel ?? key.textContent.trim()) === words,
  );
  if (!one) {
    throw new Error(`There is no key ${words}.`);
  }
  return one;
};
const lay = (root: ShadowRoot, { left, top, width, height }: DOMRect): HTMLElement => {
  const cover = document.createElement("i");
  cover.className = "planted";
  cover.style.cssText = `position: fixed; z-index: 2147483647; background: #888; pointer-events: none; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px`;
  root.append(cover);
  return cover;
};
const planted: Readonly<Record<string, readonly [plant: string, expected: RegExp]>> = {
  "weak letters": [
    `has(root, "Files").style.cssText = "color: #d0d0d0 !important; -webkit-text-fill-color: #d0d0d0"`,
    /SEEN WORDS "Files": the letters have a contrast of 1\./,
  ],
  "letters without their lower ends": [
    `const key = has(root, "Open"); const range = document.createRange(); range.selectNodeContents(key); const words = range.getBoundingClientRect(); const own = key.getBoundingClientRect(); key.style.clipPath = "inset(0 0 " + (own.bottom - words.bottom + words.height * 0.24) + "px 0)"`,
    /SEEN WORDS "Open": the lower ends of the letters are cut/,
  ],
  "a cover that lets the pointer through": [
    `const own = has(root, "Send all").getBoundingClientRect(); lay(root, new DOMRect(own.left, own.top, own.width * 0.3, own.height))`,
    /COVERED Send all: 3 of 9 places by planted/,
  ],
  "letters under a cover": [
    `const own = has(root, "Send all").getBoundingClientRect(); lay(root, new DOMRect(own.left, own.top, own.width * 0.4, own.height))`,
    /SEEN WORDS "Send all": \d of 7 letters are not seen/,
  ],
  "an icon in the color of its ground": [
    `has(root, "Arrow").querySelector("svg").style.visibility = "visible"; has(root, "Arrow").querySelector("svg").style.clipPath = "inset(50%)"`,
    /SEEN ICON of Arrow: nothing of it is seen/,
  ],
  "a number off the middle of its circle": [
    `[...root.querySelectorAll(".number[data-status='draft']:not(.pin)")].find((one) => one.checkVisibility()).style.cssText = "padding: 0 6px 5px 0 !important; display: grid; place-content: center; box-sizing: border-box"`,
    /INK of 1,badge number/,
  ],
  "a number half under a cover": [
    `const own = root.querySelector(".pin").getBoundingClientRect(); lay(root, new DOMRect(own.left, own.top, own.width / 2, own.height))`,
    /SEEN NUMBER 1: \d+ % of it is seen/,
  ],
};
const call = ({ person }: Driven, source: string): Promise<unknown> =>
  person.look({
    toString: () =>
      `(root) => { const has = ${has.toString()}; const lay = ${lay.toString()}; ${source}; }`,
  } as unknown as (root: ShadowRoot) => unknown);

for (const scale of [1, 2]) {
  test(`the measure finds what is planted, at ${scale}`, { timeout: 300_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `seen-${scale}`, "/acceptance/plants", {
      deviceScaleFactor: scale,
    });
    const { page, person, note, press, write } = run;
    await marked(run, "#new");
    await write("Wider");
    await press("Add");
    await page.waitForTimeout(600);
    await press("Settings");
    await page.waitForTimeout(600);
    const opened = await faultsSeen(page, person);
    note(`WITH THE SETTINGS ${JSON.stringify(opened)}`);
    assert.deepEqual(
      opened.filter((fault) => /not seen|nothing of it/.test(fault)),
      [],
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    const before = await faultsSeen(page, person);
    note(`BEFORE ${JSON.stringify(before)}`);
    const missed: string[] = [];
    for (const [name, [plant, expected]] of Object.entries(planted)) {
      assert.ok(!before.some((fault) => expected.test(fault)), `${name} was there before.`);
      await call(run, plant);
      await run.shot(name);
      const found = (await faultsSeen(page, person)).filter((fault) => !before.includes(fault));
      note(`PLANTED ${name}: ${JSON.stringify(found)}`);
      if (!found.some((fault) => expected.test(fault))) {
        missed.push(name);
      }
      await call(
        run,
        `for (const one of root.querySelectorAll(".planted")) one.remove(); for (const one of root.querySelectorAll(".number[data-status='draft']:not(.pin)")) one.removeAttribute("style"); for (const key of ["Files", "Open", "Arrow"]) { has(root, key).removeAttribute("style"); has(root, key).querySelector("svg")?.removeAttribute("style"); }`,
      );
    }
    assert.deepEqual(missed, []);
  });
}

test("the measure finds a ring that is not seen on a side", { timeout: 300_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "seen-ring", "/acceptance/plants", { deviceScaleFactor: 2 });
  const { page, person, note } = run;
  await person.sees("Offline");
  const own: Box = await person.look((root) => {
    const key = [...root.querySelectorAll("button")].find((one) => one.ariaLabel === "Arrow");
    const { left = 0, top = 0, right = 0, bottom = 0 } = key?.getBoundingClientRect() ?? {};
    return { left, top, right, bottom };
  });
  const look = async (): Promise<Picture> => pictureIn(await page.screenshot());
  const ringWith = async (style: string): Promise<string[]> => {
    await call(run, `has(root, "Arrow").style.cssText = ${JSON.stringify(style)}`);
    const rest = await look();
    await call(run, 'has(root, "Arrow").focus({ focusVisible: true })');
    await page.waitForTimeout(300);
    const ring = ringOf(rest, await look(), own, 2);
    await call(run, 'has(root, "Arrow").blur()');
    await page.waitForTimeout(300);
    note(`RING with "${style}": ${JSON.stringify(ring)}`);
    return faultsOfRing(ring);
  };
  assert.deepEqual(await ringWith(""), []);
  assert.deepEqual(await ringWith("clip-path: inset(-9px -9px -9px 0)"), [
    "the ring is not seen at: left",
  ]);
  assert.match(
    (await ringWith("outline: none; box-shadow: none")).join(),
    /not seen at: top, right/,
  );
});
