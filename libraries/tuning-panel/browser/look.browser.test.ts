import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";

const { LOOK_PICTURES: folder = "pictures", LIGHT_COLORS: lightColors = "light.css" } = process.env;
mkdirSync(folder, { recursive: true });
const looks = { dark: "none", light: "none", forced: "active" } as const;
type Look = keyof typeof looks;
const screen = await onScreen(import.meta.dirname);
type Page = Awaited<ReturnType<typeof screen.openPage>>;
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
  test(`the example, ${look}`, { ...screen.inBrowser, timeout: 60_000 }, async (t) => {
    const page = await screen.openPage(t, { width: 1280, height: 800 });
    await wear(page, look);
    await shoot(page, `${look}-tuning-panel-1`);
    await page.keyboard.press("v");
    await page.locator(".value-panel").waitFor();
    await shoot(page, `${look}-tuning-panel-2-values`);
    await page.locator(".value-panel .number-window").first().click();
    await shoot(page, `${look}-tuning-panel-3-number`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("b");
    await shoot(page, `${look}-tuning-panel-4-compare`);
    await page
      .getByRole("button", { name: /^Side by side/ })
      .first()
      .hover();
    await page.mouse.down();
    await shoot(page, `${look}-tuning-panel-6-held`);
    await page.mouse.move(600, 700);
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await page.keyboard.press("?");
    await shoot(page, `${look}-tuning-panel-5-help`);
  });
}
