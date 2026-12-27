import assert from "node:assert/strict";
import { test } from "node:test";

import {
  inBrowser,
  openBeside,
  openPage,
  openRoundPage,
  press,
} from "../../node/fixtures/open-round.ts";
import { openPracticeRound } from "../../node/fixtures/temporary-round.ts";

test("What was said in the older of two windows was lost.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await press(page, "2 y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  const second = await openBeside(page);
  await second.getByText("1 of 4 answered").waitFor();

  await press(page, "3 n");
  const told = page.getByRole("alert");
  await told.getByText("What you say here is kept in this browser, but not saved.").waitFor();
  await page.getByRole("button", { name: "Go on here" }).click();
  await round.saved("water/glints", ({ verdict }) => verdict === "no");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  await page.getByText("2 of 4 answered").waitFor();
  await page.getByRole("button", { name: "Ripples" }).click();
  await page.locator('.verdict[data-verdict="yes"][aria-pressed="true"]').waitFor();
  await page.keyboard.press("3");
  await page.locator('.verdict[data-verdict="no"][aria-pressed="true"]').waitFor();
  assert.deepEqual(round.verdicts(), { "water/ripples": "yes", "water/glints": "no" });
});

test("Practice promised to keep what the older of two windows said.", inBrowser, async (t) => {
  const round = openPracticeRound();
  const page = await openPage(t, await round.start("--practice"));
  await openBeside(page);
  await press(page, "2 y");
  const told = page.getByRole("alert");
  await told.getByText("In practice, what you say here is lost.").waitFor();
  assert.doesNotMatch((await told.textContent()) ?? "", /kept|saved/);
  await page.getByRole("button", { name: "Practice anew here" }).click();
  await page.getByText("0 of 4 answered").waitFor();
  assert.equal(round.answer(), undefined);
});
