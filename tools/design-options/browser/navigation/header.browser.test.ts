import assert from "node:assert/strict";
import { test } from "node:test";

import { inBrowser, openRoundPage } from "../../node/fixtures/open-round.ts";

test("The way to the result stayed hidden after the first typed words.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  await page.getByRole("button", { name: "Ripples" }).first().click();
  const result = page.getByRole("button", { name: "See the result" });
  const words = page.getByRole("textbox", { name: "Your words" });
  await words.click();
  assert.equal(await result.count(), 0);

  await page.keyboard.type("Too white.");
  await result.waitFor({ timeout: 5000 });
  assert.equal(await words.inputValue(), "Too white.");
  assert.ok(await words.evaluate((field) => field.matches(":focus")));

  await words.fill("");
  await result.waitFor({ state: "hidden", timeout: 5000 });
});
