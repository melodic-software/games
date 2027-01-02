import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import {
  boxesOf,
  doMeet,
  inBrowser,
  openBeside,
  openRoundPage,
} from "../../node/fixtures/open-round.ts";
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

test("Words for an option added since a taken draft were lost.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await round.stop();
  await say(page, "Ripples", "Too white.");
  await page.getByRole("alert").getByText("Not saved yet.").waitFor();
  await page.goto("about:blank");

  await page.goto(await restartWith(round, "today", "ripples", "glints", "foam"));
  await takeThem(page).click();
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
  const gone = page.locator(".said-question", { hasText: "Removed options" });
  await page.getByRole("button", { name: "See the result" }).click();
  await gone.getByText("Softer foam.").waitFor();
  await gone.getByRole("heading", { name: "foam", exact: true }).waitFor();
  await gone.getByText("What does the water look like?", { exact: true }).waitFor();
  await gone.getByText("These options are no longer part of the round.").waitFor();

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

test("Words typed after a draft was taken were deleted with it.", inBrowser, async (t) => {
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
  const told = page.getByRole("alert");
  await told.getByText("Not saved yet.").waitFor();
  await older.keyboard.type(" Too wide.");
  await older.goto("about:blank");
  await page.unroute("**/answer");
  await round.saved("water/ripples", ({ words }) => words === "Too white.");
  await told.waitFor({ state: "hidden" });

  await page.reload();
  await page.getByRole("dialog").getByText("Too white. Too wide.").waitFor();
  await takeThem(page).click();
  await round.saved("water/ripples", ({ words }) => words.endsWith("Too white. Too wide."));
  await page.reload();
  await page.getByText("0 of 4 answered").waitFor();
  assert.equal(await takeThem(page).count(), 0);
});

for (const choice of ["Take them", "Drop them"]) {
  test(`"${choice}" deleted words that were never shown.`, inBrowser, async (t) => {
    const { round, page: older } = await openRoundPage(t);
    const page = await openBeside(older);
    await say(page, "Glints", "Too bright.");
    await round.saved("water/glints", ({ words }) => words === "Too bright.");
    await say(older, "Ripples", "Too white.");
    await older.getByRole("alert").getByText("but not saved.").waitFor();

    await page.reload();
    const asked = page.getByRole("dialog");
    await asked.getByText("Too white.").waitFor();
    await older.keyboard.type(" Too wide.");
    await older.goto("about:blank");
    await page.getByRole("button", { name: choice }).click();
    await asked.getByText("Too white. Too wide.").waitFor();
    await asked.getByText("You wrote more since you were asked.").waitFor();
    await takeThem(page).click();
    await asked.waitFor({ state: "hidden" });
    await round.saved("water/ripples", ({ words }) => words === "Too white. Too wide.");
    await page.reload();
    await page.getByText("0 of 4 answered").waitFor();
    assert.equal(await asked.count(), 0);
  });
}

test("Nothing led to taken words for an option that is gone.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await round.stop();
  await say(page, "Ripples", "Too white.");
  await page.getByRole("alert").getByText("Not saved yet.").waitFor();
  await page.goto("about:blank");

  await page.goto(await restartWith(round, "today", "glints"));
  await takeThem(page).click();
  await page.getByText("0 of 3 answered").waitFor();
  await page.getByRole("button", { name: "See the result" }).waitFor();
  await page
    .getByText("You also spoke about options that are no longer part of the round.")
    .waitFor();
  await page.getByRole("button", { name: "Review your answers" }).click();
  const words = page.locator(".said-question").getByText("Too white.");
  await words.waitFor();
  assert.ok(await words.evaluate((node) => node.getBoundingClientRect().bottom <= innerHeight));
});

test(
  "On a narrow page the last panel covered words for an option that is gone.",
  inBrowser,
  async (t) => {
    const { round, page } = await openRoundPage(t);
    await say(page, "Ripples", "Too white.");
    await round.saved("water/ripples", ({ words }) => words === "Too white.");
    await page.goto("about:blank");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(await restartWith(round, "today", "glints"));
    await page.getByRole("button", { name: "Review your answers" }).click();
    await page.locator(".said-question").getByText("Too white.").waitFor();
    const [panel] = await boxesOf(page, ".last-words");
    const said = await boxesOf(page, ".said-question");
    assert.ok(panel);
    assert.deepEqual(
      said.filter((one) => doMeet(one, panel)),
      [],
    );
  },
);

test("A browser without room promised to keep the words.", inBrowser, async (t) => {
  const { page: older } = await openRoundPage(t);
  await openBeside(older);
  await say(older, "Ripples", "Too white.");
  const told = older.getByRole("alert");
  await told.getByText("What you say here is kept in this browser, but not saved.").waitFor();
  await older.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("The browser has no room left.", "QuotaExceededError");
    };
  });
  await older.keyboard.type(" Too wide.");
  await told.getByText("no room left for your words. Copy them before you go on here.").waitFor();
  assert.doesNotMatch((await told.textContent()) ?? "", /is kept/);
});
