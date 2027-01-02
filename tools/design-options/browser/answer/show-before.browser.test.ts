import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { inBrowser, openPage } from "../../node/fixtures/open-round.ts";
import { type Color, paintPicture } from "../../node/fixtures/paint-image.ts";
import { openPracticeRound } from "../../node/fixtures/temporary-round.ts";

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
  test(`before ${width} ${colorScheme}`, { ...inBrowser, timeout: 120_000 }, async (t) => {
    const round = openPracticeRound();
    for (const name of ["today", "ripples", "glints"]) {
      const picture = paintPicture({ width: 1600, height: 900 }, pond(name !== "today"));
      round.put(join(round.folder, `pictures/${name}.png`), picture);
    }
    const page = await openPage(t, await round.start());
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await page.keyboard.press("2");
    await page.waitForTimeout(400);
    const box = (await page.locator(".cell-1 .pane img").first().boundingBox()) ?? assert.fail();
    await page.mouse.click(box.x + 0.49 * box.width, box.y + 0.53 * box.height);
    await page.keyboard.type("These rings hide the frog.");
    await page.getByRole("button", { name: "Change this" }).click();
    await page.waitForTimeout(600);
    const picture = (await page.screenshot({ type: "jpeg", quality: 82 })).toString("base64");
    const parts = picture.match(/.{1,3000}/g) ?? [];
    const name = `before-${width}-${colorScheme}`;
    process.stdout.write(`${parts.map((part, at) => `PIC ${name} ${at} ${part}`).join("\n")}\n`);
  });
}
