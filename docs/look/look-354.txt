import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { atRow, request } from "./fixtures/asked.ts";
import { stageAt } from "./fixtures/callouts.ts";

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
  test(`two agents ask, ${colorScheme}`, { timeout: 90_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageAt(cleanUp, "/bays");
    const errors: string[] = [];
    page.on("pageerror", ({ message }) => errors.push(message));
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    if (colorScheme === "dark") {
      await page.addStyleTag({ content: darkPage });
    }
    await ask({ word: "request", request: request("choose"), agent: "Planner" });
    await person.sees("Which layout should this page use?");
    await ask({ word: "request", request: request("approve", atRow), agent: "Painter" });
    await person.sees(isAfter ? "Planner asks. 1 more question waits." : "Is it good to merge?");
    await shoot(page, `${colorScheme}-two-ask`);
    if (isAfter) {
      await person.press("Other question");
      await person.sees("Painter asks. 1 more question waits.");
    }
    await shoot(page, `${colorScheme}-other-question`);
    await person.press("Approve");
    await person.press("Send");
    await person.sees("Sent. Thank you.");
    await shoot(page, `${colorScheme}-sent`);
    assert.deepEqual(errors, []);
  });
}
