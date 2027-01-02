import assert from "node:assert/strict";
import { test } from "node:test";

import type { BrowserContextOptions } from "playwright-core";

import { drivenAt, expanded, toThemes } from "./fixtures/acceptance.ts";

const looks: Readonly<Record<string, BrowserContextOptions>> = {
  "1280-light": {},
  "1280-dark": { colorScheme: "dark" },
  "390-light": { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  "zoom-200": { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  forced: { forcedColors: "active", colorScheme: "dark" },
};
function toTheMiddle(root: ShadowRoot): void {
  for (const one of root.querySelectorAll(".desk *")) {
    if (/auto|scroll/.test(getComputedStyle(one).overflowY)) {
      one.scrollTop = (one.scrollHeight - one.clientHeight) / 2;
    }
  }
}
function toTheEnd(root: ShadowRoot): void {
  for (const one of root.querySelectorAll(".desk *")) {
    if (/auto|scroll/.test(getComputedStyle(one).overflowY)) {
      one.scrollTop = one.scrollHeight;
    }
  }
}
for (const [name, options] of Object.entries(looks)) {
  test(`themes at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `themes-${name}`, "/acceptance/plants", options);
    const { page, person, step, press, has, hit, on, write, note } = run;
    await step("themes", async () => {
      await expanded(run);
      await toThemes(run);
    });
    await step("themes in the middle", () => person.look(toTheMiddle));
    await step("themes at the end", () => person.look(toTheEnd));
    await step("another theme", () => press("Use the theme Dark green"));
    await step("more for a theme", () => press("More for Dark green"));
    await step("more closed", () => page.keyboard.press("Escape"));
    await step("the look is edited", () => press("Customize theme"));
    await step("edit in the middle", () => person.look(toTheMiddle));
    await step("edit at the end", () => person.look(toTheEnd));
    await step("a value changed", async () => {
      await person.goToKey("Text size");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await person.sees("modified by you: 1");
    });
    await step("a value is looked for", async () => {
      await person.goToKey("Find a value");
      await page.keyboard.type("shadow");
    });
    await step("nothing is found", () => page.keyboard.type("zebra"));
    await step("found again", () => page.keyboard.press("Escape"));
    await step("save as", () => press("Save as"));
    await step("saved", async () => {
      await page.keyboard.press("Enter");
      await person.sees("My dark green: yours");
    });
    await step("more for my theme", () => press("More for My dark green"));
    await step("deleted", () => press("Delete"));
    await step("deleted theme is back", () => press("Undo"));
    await step("back to the settings", async () => {
      await page.keyboard.press("Escape");
      await expanded(run);
      await toThemes(run);
      await press("Settings");
      assert.ok(await has("Themes"));
      assert.ok(!(await has("Customize theme")));
    });
    await step("themes closed", () => page.keyboard.press("Escape"));
    await step("closed until the list is there", async () => {
      for (let tries = 0; tries < 4 && !(await has("Files")); tries += 1) {
        await page.keyboard.press("Escape");
      }
      assert.ok(await has("Files"));
    });
    await step("a comment with the theme", async () => {
      await press("Point");
      await person.mayMark();
      await hit(await on("#new"));
      await person.sees("Add");
      await write("Wider, please");
    });
    await step("loaded again", async () => {
      await page.reload();
      await page.waitForTimeout(900);
      note(`After the reload the field says: ${await person.words("Comment")}`);
    });
    assert.deepEqual(run.failed(), []);
  });
}
