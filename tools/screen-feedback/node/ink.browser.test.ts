import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type Box,
  faintIcons,
  inkOn,
  offMiddle,
  signsIn,
} from "@melodic-software/browser-fixtures/ink.ts";
import { startLocalChromium } from "@melodic-software/browser-launcher/browsers/local-chromium.ts";
import type { BrowserContext } from "playwright-core";

import { asked } from "./fixtures/asked.ts";
import { inBrowser } from "./fixtures/callouts.ts";
import { serveHosted, toolStands } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";

const grounds = { light: "#ffffff", dark: "#101418" };
const steps = ["Settings", "Themes", "Use the theme Dark green"];

const mostPixelsApart = 0.75;
function partsOfNotice(root: ShadowRoot) {
  const at = (selector: string): Element => {
    const found = root.querySelector(selector);
    if (!found) {
      throw new Error(`There is no ${selector}`);
    }
    return found;
  };
  const boxOf = (one: Element | Range): Box => {
    const { left, top, right, bottom } = one.getBoundingClientRect();
    return { left, top, right, bottom };
  };
  const texts = [at(".notice > span"), at(".notice .button-words")];
  const [card, key] = [boxOf(at(".notice")), boxOf(at(".notice button"))];
  const signs = texts.map((text, index) => {
    const range = document.createRange();
    range.selectNodeContents(text);
    const box = boxOf(range);
    return {
      name: text.textContent,
      kind: "letter" as const,
      control: index,
      face: index === 0 ? card : key,
      box,
      words: box,
      isAlone: false,
      hasOtherRows: false,
    };
  });
  return { card, key, signs, sizes: texts.map((text) => getComputedStyle(text).fontSize) };
}

async function openAt(
  kind: Kind,
  deviceScaleFactor: number,
  cleanUp: AsyncDisposableStack,
): Promise<BrowserContext> {
  if (kind !== "chromium") {
    return newProfile(kind, cleanUp, { viewport: { width: 1280, height: 800 }, deviceScaleFactor });
  }
  const ownScreen = [`--force-device-scale-factor=${deviceScaleFactor}`, "--window-size=1280,900"];
  const browser = await startLocalChromium({ args: ownScreen }, cleanUp);
  return browser.newContext({ viewport: null });
}

test("each drawing of the panel stands out at normal resolution", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person, page } = await asked(cleanUp, "choose");
  await person.seesKey("All tools");
  await page.waitForTimeout(400);
  for (const step of ["", "All tools", "Details", "Settings"]) {
    if (step) {
      await person.press(step);
      await page.waitForTimeout(400);
    }
    assert.deepEqual(await faintIcons(page, await person.look(signsIn)), [], `after "${step}"`);
  }
});

for (const kind of kinds) {
  for (const deviceScaleFactor of [1, 1.25, 1.5, 2]) {
    const name = `letters of the tool stand in the middle at ${deviceScaleFactor} in ${kind}`;
    test(name, { skip: whyNot(kind), timeout: 60_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const site = await serveHosted(cleanUp);
      const profile = await openAt(kind, deviceScaleFactor, cleanUp);
      const page = await profile.newPage();
      await page.goto(`${site.url}/next`);
      const person = await personAt(page);
      await person.press("Feedback");
      await toolStands(page);
      await person.press("Expand");
      for (const step of ["", ...steps]) {
        if (step) {
          await person.press(step);
        }
        for (const [colorScheme, ground] of Object.entries(grounds)) {
          await page.evaluate((color) => {
            document.body.style.background = color;
          }, ground);
          await page.waitForTimeout(400);
          assert.deepEqual(
            await offMiddle(page, await person.look(signsIn)),
            [],
            `after "${step}", ${colorScheme}`,
          );
        }
      }
    });
  }
  for (const deviceScaleFactor of [1, 1.25, 1.5, 2, 3]) {
    const name = `a notice and its action stand on one line at ${deviceScaleFactor} in ${kind}`;
    test(name, { skip: whyNot(kind), timeout: 60_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const site = await serveHosted(cleanUp);
      const page = await (await openAt(kind, deviceScaleFactor, cleanUp)).newPage();
      await page.goto(`${site.url}/next`);
      const person = await personAt(page);
      await person.press("Feedback");
      await toolStands(page);
      await person.press("Point");
      await person.mark(300, 300);
      await person.write("Wider");
      await person.press("Add");
      await person.shows(["1"]);
      const { x, y } = await person.pinAt("1");
      await page.mouse.click(x, y, { button: "right" });
      await person.click("[role=menuitem]:last-of-type");
      await person.sees("Comment deleted");
      await page.waitForTimeout(400);
      const { card, key, signs, sizes } = await person.look(partsOfNotice);
      const spaces = [key.top - card.top, card.bottom - key.bottom, card.right - key.right];
      assert.equal(new Set(sizes).size, 1, `text of ${sizes.join(" and ")}`);
      assert.ok(Math.max(...spaces) - Math.min(...spaces) < 0.6, `space of ${spaces.join()}`);
      const [words, undo] = await inkOn(page, signs);
      assert.ok(words && undo);
      for (const edge of ["top", "bottom"] as const) {
        const apart = Math.abs(words.ink[edge] - undo.ink[edge]);
        assert.ok(apart <= mostPixelsApart, `${edge}: ${apart} pixels apart`);
      }
      const start = words.ink.left / deviceScaleFactor - card.left;
      assert.ok(Math.abs(start - (spaces[0] ?? 0)) < 3, `${start} before the words`);
    });
  }
  test(`the number of a comment stands in the middle of its circle in ${kind}`, {
    skip: whyNot(kind),
    timeout: 60_000,
  }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const site = await serveHosted(cleanUp);
    const page = await (await openAt(kind, 2, cleanUp)).newPage();
    await page.goto(`${site.url}/next`);
    const person = await personAt(page);
    await person.press("Feedback");
    await toolStands(page);
    await person.press("Point");
    await person.mark(300, 300);
    await person.write("Wider");
    await person.seesKey("Undo");
    await page.waitForTimeout(400);
    const numbers = (await person.look(signsIn)).filter(({ name }) => /^1,.*number/.test(name));
    assert.ok(numbers.some(({ name }) => name === "1,badge number"));
    assert.deepEqual(await offMiddle(page, numbers), []);
  });
}
