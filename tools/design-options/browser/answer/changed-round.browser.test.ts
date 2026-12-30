import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { inBrowser, openBeside, openRoundPage } from "../../node/fixtures/open-round.ts";
import { changedRound } from "../../node/fixtures/small-round.ts";
import type { PracticeRound } from "../../node/fixtures/temporary-round.ts";

async function restartWith(round: PracticeRound, ...options: readonly string[]): Promise<string> {
  await round.stop();
  round.put(join(round.folder, "round.json"), JSON.stringify(changedRound(...options)));
  return round.start();
}
const openOption = (page: Page, name: string): Promise<void> =>
  page.getByRole("button", { name }).first().click();
const wordsIn = (page: Page) => page.getByRole("textbox", { name: "Your words" });
async function say(page: Page, option: string, words: string): Promise<void> {
  await openOption(page, option);
  await wordsIn(page).click();
  await page.keyboard.type(words);
}
const takeThem = (page: Page) => page.getByRole("button", { name: "Take them" });

test("Words for an option added since a resumed draft were lost.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await round.stop();
  await say(page, "Ripples", "Too white.");
  await page.getByRole("alert").getByText("Not saved yet.").waitFor();
  await page.goto("about:blank");

  await page.goto(await restartWith(round, "today", "ripples", "glints", "foam"));
  await say(page, "foam", "Softer foam.");
  await round.saved("water/foam", ({ words }) => words === "Softer foam.");
  await round.saved("water/ripples", ({ words }) => words === "Too white.");
  await page.reload();
  await openOption(page, "foam");
  assert.equal(await wordsIn(page).inputValue(), "Softer foam.");
});

test("Taken words for an option that is gone were lost.", inBrowser, async (t) => {
  const { round, page: older } = await openRoundPage(
    t,
    changedRound("today", "ripples", "glints", "foam"),
  );
  await restartWith(round, "today", "ripples", "glints");
  const page = await openBeside(older);
  await openOption(page, "Glints");
  await page.locator('.verdict[data-verdict="no"]').click();
  await round.saved("water/glints", ({ verdict }) => verdict === "no");
  await say(older, "foam", "Softer foam.");
  await older.getByRole("alert").getByText("but not saved.").waitFor();

  await page.reload();
  await page.getByRole("dialog").getByText("Softer foam.").waitFor();
  await takeThem(page).click();
  await round.saved("water/foam", ({ words }) => words === "Softer foam.");
  await round.saved("water/glints", ({ verdict }) => verdict === "no");
  const gone = page.locator(".said-question", { hasText: "No longer asked" });
  await page.getByRole("button", { name: "See the result" }).click();
  await gone.getByText("Softer foam.").waitFor();

  await page.reload();
  await page.getByRole("button", { name: "See the result" }).click();
  await gone.getByText("Softer foam.").waitFor();
  assert.equal(await takeThem(page).count(), 0);
});

test("A taken draft was deleted before its words were saved.", inBrowser, async (t) => {
  const { round, page: older } = await openRoundPage(t);
  const page = await openBeside(older);
  await say(page, "Glints", "Too bright.");
  await round.saved("water/glints", ({ words }) => words === "Too bright.");
  await say(older, "Ripples", "Too white.");
  await older.getByRole("alert").getByText("but not saved.").waitFor();

  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("The browser has no room left.", "QuotaExceededError");
    };
  });
  await page.route("**/answer", (route) => route.abort());
  await page.reload();
  await takeThem(page).click();
  await page.getByRole("alert").getByText("Not saved yet.").waitFor();

  await page.unroute("**/answer");
  await page.reload();
  await takeThem(page).click();
  await round.saved("water/ripples", ({ words }) => words === "Too white.");
  await page.waitForFunction(
    () => !Object.keys(localStorage).some((one) => one.includes("not saved")),
  );
});
