import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { standPanel } from "./fixtures/page-parts.ts";
import { personAt } from "./fixtures/person.ts";

const isAfter = process.env["LOOK_SIDE"] === "after";
const folder = join(process.env["LOOK_PICTURES"] ?? "pictures", isAfter ? "after" : "before");
mkdirSync(folder, { recursive: true });
const schemes = ["dark", "light"] as const;
const darkPage = ":root { color-scheme: dark; background: #14181c; color: #e8eaed }";
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(folder, `${name}.png`) });
};

for (const colorScheme of schemes) {
  test(`a page with a tuning panel, ${colorScheme}`, { timeout: 90_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/page");
    await page.setViewportSize({ width: 1280, height: 720 });
    const errors: string[] = [];
    page.on("pageerror", ({ message }) => errors.push(message));
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    if (colorScheme === "dark") {
      await page.addStyleTag({ content: darkPage });
    }
    const person = await personAt(page);
    await standPanel(page);
    await shoot(page, `${colorScheme}-page-with-panel`);
    if (isAfter) {
      await person.press("Page values");
      await person.sees("Wind");
      await shoot(page, `${colorScheme}-page-values`);
    }
    assert.deepEqual(errors, []);
  });
}
