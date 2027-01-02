import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { personAt } from "../../screen-feedback/node/fixtures/person.ts";
import { openRoundPage, press } from "./fixtures/open-round.ts";

const isAfter = process.env["LOOK_SIDE"] === "after";
const folder = join(process.env["LOOK_PICTURES"] ?? "pictures", isAfter ? "after" : "before");
mkdirSync(folder, { recursive: true });
const schemes = ["dark", "light"] as const;
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(folder, `${name}.png`) });
};

const sizes = [
  { name: "1280", width: 1280, height: 720 },
  { name: "390", width: 390, height: 800 },
] as const;
for (const { name, width, height } of sizes) {
  for (const colorScheme of schemes) {
    test(`spots in a round, ${name}, ${colorScheme}`, { timeout: 90_000 }, async (t) => {
      const { page } = await openRoundPage(t);
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      const shot = (what: string): Promise<void> => shoot(page, `${name}-${colorScheme}-${what}`);
      await press(page, "2");
      await page.getByRole("heading", { name: "Ripples" }).waitFor();
      await page.waitForTimeout(1500);
      const picture = await page.locator(".cell-1 .pane img").boundingBox();
      assert.ok(picture);
      const at = { x: picture.x + picture.width * 0.3, y: picture.y + picture.height * 0.4 };
      await page.mouse.click(at.x, at.y);
      if (isAfter) {
        const person = await personAt(page);
        await person.seesKey("Add");
        await shot("1-open");
        await person.write("This ring.");
        await person.press("Keep this");
        await shot("2-kind");
        await person.press("Add");
        await person.seesNoKey("Add");
      } else {
        await page.locator(".pin-card .field").waitFor();
        await shot("1-open");
        await page.keyboard.type("This ring.");
        await page.getByRole("button", { name: "Keep this" }).click();
        await shot("2-kind");
        await page.getByRole("button", { name: "Done" }).click();
      }
      await page.mouse.move(1, 1);
      await shot("3-mark");
      await page.keyboard.press("r");
      await page.getByRole("heading", { name: "What you keep" }).waitFor();
      await shot("4-result");
    });
  }
}
