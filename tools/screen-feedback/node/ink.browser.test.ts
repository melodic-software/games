import assert from "node:assert/strict";
import { test } from "node:test";

import { faintIcons, offMiddle, signsIn } from "@melodic-software/browser-fixtures/ink.ts";
import { startLocalChromium } from "@melodic-software/browser-launcher/browsers/local-chromium.ts";
import type { BrowserContext } from "playwright-core";

import { asked } from "./fixtures/asked.ts";
import { inBrowser } from "./fixtures/callouts.ts";
import { serveHosted, toolStands } from "./fixtures/hosted-site.ts";
import { type Kind, kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";

const grounds = { light: "#ffffff", dark: "#101418" };
const steps = ["Settings", "Themes", "Use the theme Dark green"];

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
