import assert from "node:assert/strict";
import { test } from "node:test";

import { offMiddle, signsIn } from "@melodic-software/browser-fixtures/ink.ts";

import { serveHosted, toolStands } from "./fixtures/hosted-site.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";

const grounds = { light: "#ffffff", dark: "#101418" };
const steps = ["Settings", "Themes", "Use the theme Dark green"];

for (const kind of kinds) {
  for (const deviceScaleFactor of [1, 1.25, 1.5, 2]) {
    const name = `letters of the tool stand in the middle at ${deviceScaleFactor} in ${kind}`;
    test(name, { skip: whyNot(kind), timeout: 60_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const site = await serveHosted(cleanUp);
      const viewport = { width: 1280, height: 800 };
      const profile = await newProfile(kind, cleanUp, { viewport, deviceScaleFactor });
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
}
