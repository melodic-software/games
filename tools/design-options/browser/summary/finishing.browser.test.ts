import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { inBrowser, openBeside, openRoundPage, press } from "../../node/fixtures/open-round.ts";

const allSaved = "All you said is saved, and whoever waits for it knows.";

async function finish(page: Page): Promise<void> {
  await page.keyboard.press("r");
  await page.getByRole("button", { name: "Finish this round" }).click();
}
const isAtTheEnd = async (page: Page): Promise<boolean> =>
  (await page.locator(".ending").count()) > 0;

test("The last page said that all is saved after the program had ended.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await press(page, "2 y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  await round.stop();
  await finish(page);
  await page.getByRole("alert").getByText("Not saved yet.").waitFor();
  assert.equal(await isAtTheEnd(page), false);
  assert.equal(round.answer()?.isFinished, false);

  await round.start();
  await page.getByText(allSaved).waitFor();
  assert.equal(round.answer()?.isFinished, true);
});

test("The last page said that all is saved beside a newer window.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await press(page, "2 y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  await openBeside(page);
  await finish(page);
  await page.getByRole("alert").getByText("but not saved.").waitFor();
  assert.equal(await isAtTheEnd(page), false);
  assert.equal(round.answer()?.isFinished, false);

  await page.getByRole("button", { name: "Go on here" }).click();
  await page.getByText(allSaved).waitFor();
  assert.equal(round.answer()?.isFinished, true);
});

test("The last page said that all is saved while it was still sent.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await press(page, "2 y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  const arrives = Promise.withResolvers<void>();
  await page.route("**/answer", async (route) => {
    await arrives.promise;
    await route.continue();
  });
  const sent = page.waitForRequest("**/answer");
  await finish(page);
  await sent;
  assert.equal(await isAtTheEnd(page), false);
  assert.equal(round.answer()?.isFinished, false);

  arrives.resolve();
  await page.getByText(allSaved).waitFor();
  assert.equal(round.answer()?.isFinished, true);
});

test("The last page stayed after answers were added to it.", inBrowser, async (t) => {
  const { round, page: older } = await openRoundPage(t);
  const page = await openBeside(older);
  await press(page, "2 y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  await press(older, "3 n");
  await older.getByRole("alert").getByText("but not saved.").waitFor();
  await finish(page);
  await page.getByText(allSaved).waitFor();

  await page.reload();
  await page.getByRole("button", { name: "Take them" }).click();
  await page.getByText("2 of 4 answered").waitFor();
  assert.equal(await isAtTheEnd(page), false);
  await round.saved("water/glints", ({ verdict }) => verdict === "no");
  assert.equal(round.answer()?.isFinished, false);
});
