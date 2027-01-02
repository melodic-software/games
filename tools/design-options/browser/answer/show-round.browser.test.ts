import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { personAt } from "@melodic-software/screen-feedback/fixtures/person.ts";

import { inBrowser, openRoundPage, press } from "../../node/fixtures/open-round.ts";
import { type Color, paintPicture } from "../../node/fixtures/paint-image.ts";
import { smallRound } from "../../node/fixtures/small-round.ts";

const leaves = [
  [300, 250, 90],
  [780, 480, 130],
  [1250, 300, 100],
  [450, 700, 80],
] as const;
const pond =
  (hasRings: boolean) =>
  (x: number, y: number): Color => {
    for (const [left, top, size] of leaves) {
      const away = Math.hypot(x - left, (y - top) * 1.6);
      if (away < size) {
        return [70, 130 + Math.round(away / 4), 60];
      }
      if (hasRings && away < size * 2.4 && Math.floor((away - size) / 12) % 3 === 0) {
        return [170, 220, 225];
      }
    }
    return [40, 105 + Math.round(y / 20), 140];
  };

for (const [width, height, colorScheme] of [
  [1280, 720, "light"],
  [1280, 720, "dark"],
  [390, 844, "light"],
] as const) {
  test(`${width} ${colorScheme}`, { ...inBrowser, timeout: 120_000 }, async (t) => {
    const size = { width: 1600, height: 900 };
    const { page } = await openRoundPage(t, smallRound(), (round) => {
      for (const name of ["today", "ripples", "glints"]) {
        round.put(
          join(round.folder, `pictures/${name}.png`),
          paintPicture(size, pond(name !== "today")),
        );
      }
    });
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    const person = await personAt(page);
    async function show(name: string): Promise<void> {
      await page.waitForTimeout(400);
      const picture = (await page.screenshot({ type: "jpeg", quality: 82 })).toString("base64");
      const parts = picture.match(/.{1,3000}/g) ?? [];
      process.stdout.write(
        `${parts.map((part, at) => `PIC ${width}-${colorScheme}-${name} ${at} ${part}`).join("\n")}\n`,
      );
    }
    await page.waitForSelector("[data-screen-feedback]", { state: "attached" });
    await show("0-start");
    await page.keyboard.press("2");
    await show("1-option");
    const box = (await page.locator(".cell-1 .pane img").first().boundingBox()) ?? assert.fail();
    const at = (right: number, down: number) =>
      page.mouse.click(box.x + right * box.width, box.y + down * box.height);
    await at(0.49, 0.53);
    await person.write("These rings hide the frog.");
    await show("2-writing");
    await person.press("Change this");
    await show("3-kind");
    const row = await person.look((root) => {
      const { right = 0, bottom = 0 } = root.querySelector(".kind")?.getBoundingClientRect() ?? {};
      return { x: right - 60, y: bottom - 12 };
    });
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.waitForTimeout(500);
    await page.mouse.move(row.x, row.y);
    await page.waitForTimeout(1000);
    await show("3-tooltip");
    await person.press("Add");
    await person.seesNoKey("Add");
    await at(0.2, 0.3);
    await person.press("Keep this");
    await person.press("Add");
    await person.seesNoKey("Add");
    await show("4-two-marks");
    const { x, y } = await person.pinAt("1");
    await page.mouse.click(x, y);
    await person.seesKey("Add");
    await show("5-open-again");
    await page.keyboard.press("Escape");
    await person.seesNoKey("Add");
    await press(page, "3");
    await show("6-other-option");
    await press(page, "r");
    await show("7-result");
  });
}
