import assert from "node:assert/strict";
import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { allOnPage, leaksIn, preferencesIn } from "../../node/fixtures/blind-page.ts";
import { inBrowser, openRoundPage, press } from "../../node/fixtures/open-round.ts";
import { blindRound, variedRound } from "../../node/fixtures/small-round.ts";
import type { PracticeRound } from "../../node/fixtures/temporary-round.ts";

function oneFileOf({ folder }: PracticeRound, name = "thundercloud.png") {
  const [file, aside] = [join(folder, "pictures", name), join(folder, "aside")];
  return { takeAway: () => renameSync(file, aside), putBack: () => renameSync(aside, file) };
}

const missing =
  "A file of this round is missing or cannot be read. Once it is back, the round goes on.";

const areAllSeen = (page: Page, place: string): Promise<boolean> =>
  page
    .locator(`${place} img`)
    .evaluateAll((all) => all.every((one) => (one as HTMLImageElement).naturalWidth > 0));

test("The page did not say that a file is missing, or never went on.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const { takeAway, putBack } = oneFileOf(round);
  await press(page, "Enter");
  takeAway();
  await page.keyboard.press("1");
  await page.getByRole("alert").getByText("A file of this round is missing").waitFor();
  assert.deepEqual(leaksIn(await allOnPage(page)), []);
  putBack();
  await round.kept(({ comparisons }) => comparisons?.[0]?.preference !== null);
  await page.getByRole("alert").waitFor({ state: "hidden" });
});

test("A choice was taken while a picture could not be seen.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const { takeAway, putBack } = oneFileOf(round);
  takeAway();
  await page.keyboard.press("Enter");
  const question = page.locator(".blind-question");
  await question.getByRole("status").getByText(missing).waitFor();
  for (const name of ["Prefer A", "Prefer B", "No difference"]) {
    assert.ok(await question.getByRole("button", { name }).isDisabled(), name);
  }
  await press(page, "1 2 0");
  assert.equal(await page.getByRole("button", { pressed: true }).count(), 0);
  assert.deepEqual(preferencesIn(round), [null, null]);
  assert.deepEqual(leaksIn(await allOnPage(page)), []);

  putBack();
  await question.getByRole("status").getByText("Choose the one you like more.").waitFor();
  assert.ok(await areAllSeen(page, ".blind-question"));
  await question.getByRole("heading", { name: "Which water do you like more?" }).waitFor();
  await press(page, "1");
  await round.kept(({ comparisons }) => comparisons?.[0]?.preference !== null);
});

test("A page waited for ever for a picture of an older draw.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const { takeAway, putBack } = oneFileOf(round);
  takeAway();
  await press(page, "Enter");
  const question = page.locator(".blind-question");
  await question.getByRole("status").getByText(missing).waitFor();
  await round.stop();
  putBack();
  round.change(blindRound({ questions: blindRound().questions.toReversed() }));
  rmSync(round.answerFile);
  await round.start();
  await page.getByRole("alert").getByText("The letters were given out anew").waitFor();
  await page.getByRole("button", { name: "Go on here" }).click();
  await page.getByText("0 of 2 answered").waitFor();
  assert.deepEqual(preferencesIn(round), [null, null]);
});

test("A choice was taken while a sound could not be played.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, variedRound());
  const { takeAway, putBack } = oneFileOf(round, "didgeridoo.wav");
  takeAway();
  await press(page, "Enter PageUp");
  const question = page.locator(".blind-question");
  await question.getByRole("status").getByText(missing).waitFor();
  await press(page, "1 0");
  assert.deepEqual(preferencesIn(round), [null, null, null]);

  putBack();
  await question.getByRole("status").getByText("Choose the one you like more.").waitFor();
  for (const play of await page.getByRole("button", { name: "Play", exact: true }).all()) {
    await play.click();
    await page.waitForFunction(
      () =>
        [
          ...(document.querySelector("[data-screen]")?.shadowRoot?.querySelectorAll("audio") ?? []),
        ].filter(({ paused, currentTime }) => !paused && currentTime > 0).length === 1,
    );
    await page.getByRole("button", { name: "Pause", exact: true }).click();
  }
  await press(page, "0");
  await round.kept(({ comparisons }) => comparisons?.[2]?.preference !== null);
});

test(
  "The closer view took a choice for a picture that it could not show.",
  inBrowser,
  async (t) => {
    const { round, page } = await openRoundPage(t, variedRound());
    const { takeAway, putBack } = oneFileOf(round, "buttercup.png");
    takeAway();
    await press(page, "Enter z");
    const closer = page.locator(".blind-closer");
    await closer.getByRole("status").getByText(missing).waitFor();
    await press(page, "1 2 0");
    assert.equal(await closer.getByRole("button", { pressed: true }).count(), 0);
    assert.deepEqual(preferencesIn(round), [null, null, null]);
    putBack();
    await closer.getByRole("status").getByText("Choose the one you like most.").waitFor();
    assert.ok(await areAllSeen(page, ".blind-closer"));
    const notLoaded = closer.getByText("This picture did not load.").filter({ visible: true });
    assert.equal(await notLoaded.count(), 0);
    await press(page, "0");
    await round.kept(({ comparisons }) => comparisons?.[0]?.preference !== null);
  },
);

test("A choice was taken before the pictures were there.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const isLetThrough = Promise.withResolvers<void>();
  await page.route("**/shows/**", async (route) => {
    await isLetThrough.promise;
    await route.continue();
  });
  await page.keyboard.press("Enter");
  const told = page.locator(".blind-question").getByRole("status");
  await told.getByText("Choose the one you like more.").waitFor();
  await page.keyboard.press("1");
  await told.getByText("The options are still loading.").waitFor();
  assert.ok(await page.getByRole("button", { name: "Prefer A" }).isDisabled());
  isLetThrough.resolve();
  await told.getByText("Choose the one you like more.").waitFor();
  await press(page, "2");
  await round.kept(({ comparisons }) => comparisons?.[0]?.preference !== null);
  const [water] = round.answer()?.comparisons ?? [];
  assert.deepEqual(water?.preference, { says: "prefers", option: water?.options[1]?.id });
  await page.getByRole("button", { name: "Prefer B", pressed: true }).waitFor();
});

test("A page that was opened while a file is missing never went on.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, blindRound());
  const { takeAway, putBack } = oneFileOf(round);
  takeAway();
  await page.reload();
  const told = page.getByRole("alert").getByText(missing);
  await told.waitFor();
  const openings: string[] = [];
  page.on("request", (request) => openings.push(request.url()));
  putBack();
  await page.locator('.round[data-view="start"]').waitFor();
  assert.equal(await told.count(), 0);
  assert.ok(!openings.includes(page.url()), "nobody had to load the page again");
  await press(page, "Enter 1");
  await round.kept(({ comparisons }) => comparisons?.[0]?.preference !== null);
  assert.ok(await page.getByRole("alert").isHidden());
});
