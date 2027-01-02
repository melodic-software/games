import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";

import { coloredRound } from "../../node/fixtures/colored-rounds.ts";
import { openPage } from "../../node/fixtures/fake-page.ts";
import { scratch } from "../../node/fixtures/only-programs.ts";
import { askForPicks } from "../../node/review/ask-for-picks.ts";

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
  test(`picking a picture, ${look}`, { ...screen.inBrowser, timeout: 60_000 }, async (t) => {
    const pair = coloredRound("brass-orchard-1", { ink: "teal", chalk: "teal" });
    const { address } = await openPage(t, (port) =>
      askForPicks({ rounds: [pair], picks: join(scratch, `look-${look}`), by: "test", port }),
    );
    const page = await screen.openPage(t, { width: 1280, height: 800, page: address });
    await wear(page, look);
    await page.locator(".judge-letter:not([hidden])").first().waitFor();
    await shoot(page, `${look}-image-generation-1-first`);
    await page.keyboard.press("1");
    await shoot(page, `${look}-image-generation-2-chosen`);
    await page.keyboard.press("?");
    await shoot(page, `${look}-image-generation-3-help`);
    await page.keyboard.press("Escape");
    await page
      .locator("textarea:visible")
      .first()
      .fill(
        Array.from({ length: 8 }, (_, at) => `Line ${at + 1} of what I want to say`).join("\n"),
      );
    await shoot(page, `${look}-image-generation-4-words`);
  });
}
