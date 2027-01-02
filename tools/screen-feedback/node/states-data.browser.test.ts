import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";

import colorSets from "./fixtures/color-sets.json" with { type: "json" };

await import("./fixtures/ordinary-browsers.ts");
const [repository = ""] = import.meta.dirname.split("/tools/screen-feedback");
const sets = { "green-dark": {}, ...colorSets };
const pages = [
  {
    folder: "libraries/design-system/browser",
    page: "fixtures/controls.html",
    kinds: [
      ["key", ".panel .button"],
      ["primary-key", ".panel .button.go"],
      ["small-key", ".panel .button.small"],
      ["icon-key", ".panel .button.square"],
      ["latch", ".panel .button.latch"],
      ["quiet-key", ".panel .quiet-button"],
      ["choice", ".panel .radio-group button:nth-of-type(3)"],
      ["words", ".panel input[aria-label=Name]"],
      ["number", ".panel input[type=number]"],
      ["search", ".panel input[type=search]"],
      ["lines", ".panel textarea"],
      ["slider", ".panel .slider"],
      ["wheel", ".panel .thumbwheel"],
      ["key-on-sheet", ".sheet .button"],
      ["words-on-sheet", ".sheet input[aria-label=Name]"],
    ],
  },
  {
    folder: "libraries/tuning-panel/browser",
    page: "fixtures/two-lists.html?count=3",
    kinds: [
      ["panel-search", ".finder input"],
      ["panel-number", ".value-list input"],
      ["panel-slider", ".value-list .slider"],
      ["panel-group", ".group-head"],
    ],
  },
] as const;

const change = {
  chosen: (one: Element) => {
    one.setAttribute(one.matches("[role=radio]") ? "aria-checked" : "aria-pressed", "true");
  },
  wrong: (one: Element) => one.setAttribute("aria-invalid", "true"),
  off: (one: Element) => one.setAttribute("disabled", ""),
};
async function crop(page: Page, name: string, place: string): Promise<void> {
  await page.waitForTimeout(250);
  const box = await page
    .locator(place)
    .first()
    .evaluate((one) => {
      const { x, y, width, height } = (one.closest(".takes-ring") ?? one).getBoundingClientRect();
      return {
        x: x - 12,
        y: y - 12,
        width: Math.min(width, one.matches(".row") ? 420 : 190) + 24,
        height: height + 24,
      };
    });
  const text = (await page.screenshot({ clip: box })).toString("base64");
  const parts = text.match(/.{1,20000}/g) ?? [];
  for (const [at, part] of parts.entries()) {
    process.stdout.write(`PICTURE ${name} ${at + 1}/${parts.length} ${part}\n`);
  }
}

for (const { folder, page: address, kinds } of pages) {
  const screen = await onScreen(join(repository, folder));
  for (const [set, colors] of Object.entries(sets)) {
    test(`states of ${folder} ${set}`, { timeout: 200_000 }, async (t) => {
      const page = await screen.openPage(t, { width: 1366, height: 1000, scale: 2, page: address });
      await page.locator("button").first().waitFor();
      const rule = Object.entries(colors).map(([name, color]) => `--${name}: ${color};`);
      await page.evaluate((text) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`:host { ${text} }`);
        document.querySelector("[data-screen]")?.shadowRoot?.adoptedStyleSheets.push(sheet);
      }, rule.join(" "));
      for (const [kind, place] of kinds) {
        const one = page.locator(place).first();
        await crop(page, `${set}_${kind}_1rest`, place);
        await one.hover();
        await crop(page, `${set}_${kind}_2pointer`, place);
        await page.mouse.down();
        await crop(page, `${set}_${kind}_4pressed`, place);
        await page.mouse.move(1360, 995);
        await page.mouse.up();
        await page.keyboard.press("Shift");
        await one.focus();
        await crop(page, `${set}_${kind}_3focus`, place);
        await one.evaluate((at: HTMLElement) => at.blur());
        for (const [state, act] of Object.entries(change)) {
          await one.evaluate(act);
          await crop(page, `${set}_${kind}_5${state}`, place);
          await one.evaluate((at) => {
            for (const name of ["aria-invalid", "disabled"]) {
              at.removeAttribute(name);
            }
            for (const name of ["aria-pressed", "aria-checked"]) {
              if (at.hasAttribute(name)) {
                at.setAttribute(name, "false");
              }
            }
          });
        }
      }
      if (folder.includes("tuning-panel")) {
        await crop(page, `${set}_panel-row_1rest`, ".value-list .row");
        await page.locator(".value-list .slider").first().focus();
        await page.keyboard.press("ArrowRight");
        await page
          .locator(".value-list .slider")
          .first()
          .evaluate((at: HTMLElement) => at.blur());
        await crop(page, `${set}_panel-row_5changed`, ".value-list .row");
      }
      await page.mouse.move(1360, 995);
      const whole = (await page.screenshot()).toString("base64").match(/.{1,20000}/g) ?? [];
      for (const [at, part] of whole.entries()) {
        process.stdout.write(
          `PICTURE ${set}_whole-${kinds.length} ${at + 1}/${whole.length} ${part}\n`,
        );
      }
      assert.ok(page.url());
    });
  }
}
