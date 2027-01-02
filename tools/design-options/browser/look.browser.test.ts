import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { inBrowser, openRoundPage } from "../node/fixtures/open-round.ts";

const { LOOK_PICTURES: folder = "pictures", LIGHT_COLORS: lightColors = "light.css" } = process.env;
mkdirSync(folder, { recursive: true });
const looks = { dark: "none", light: "none", forced: "active" } as const;
type Look = keyof typeof looks;

async function wear(page: Page, look: Look): Promise<void> {
  await page.emulateMedia({ forcedColors: looks[look] });
  if (look === "light") {
    await page.addStyleTag({ content: readFileSync(lightColors, "utf8") });
  }
}
async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(600);
  const picture = await page.screenshot({ path: join(folder, `${name}.png`) });
  assert.equal(picture.readUInt32BE(16), page.viewportSize()?.width);
}

for (const look of ["dark", "light", "forced"] as const) {
  test(`a round of options, ${look}`, { ...inBrowser, timeout: 60_000 }, async (t) => {
    const { page } = await openRoundPage(t);
    await wear(page, look);
    await shoot(page, `${look}-design-options-1-first`);
    await page.getByRole("button", { name: "2. Which frog?" }).click();
    await page.keyboard.press("1");
    await page.locator('.option:nth-child(1)[aria-current="true"]').waitFor();
    await shoot(page, `${look}-design-options-2-chosen`);
    await page.keyboard.press("?");
    await shoot(page, `${look}-design-options-3-help`);
    await page.keyboard.press("Escape");
    await page
      .locator("textarea:visible")
      .first()
      .fill(
        Array.from({ length: 8 }, (_, at) => `Line ${at + 1} of what I want to say`).join("\n"),
      );
    await shoot(page, `${look}-design-options-4-words`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("r");
    await page
      .locator("textarea:visible")
      .first()
      .fill(Array.from({ length: 30 }, (_, at) => `Line ${at + 1}`).join("\n"));
    await shoot(page, `${look}-design-options-5-result`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.locator(".cell .pane").first().click();
    await page.locator(".pin-card .field").waitFor();
    await shoot(page, `${look}-design-options-6-spot`);
  });
}
