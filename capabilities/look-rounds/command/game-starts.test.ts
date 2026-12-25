import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

import { openRound } from "./fixtures/ask-page.ts";
import { inBrowser, openRoundPage, press, viewOf } from "./fixtures/open-round.ts";
import { freePort, openPracticeRound, type PracticeRound } from "./fixtures/practice-round.ts";
import { gameProgram, smallRound, withGame } from "./fixtures/small-round.ts";
import { optionIn } from "./page/answer/answer.ts";

const withSlowRipples = {
  game: { ...withGame.game, serve: `${withGame.game.serve} ripples` },
};
const wasPlayed = (round: PracticeRound, option: string): boolean | undefined => {
  const answer = round.answer();
  return answer && optionIn(answer, { question: "water", option })?.wasPlayed;
};

test(
  "A game that loads frame by frame never got ready behind the pictures.",
  inBrowser,
  async (t) => {
    const { page } = await openRoundPage(t, smallRound(withGame));
    await page.getByText("Getting Frog Hop ready.").waitFor();
    const place = page.locator(".playing.is-preparing");
    assert.ok(Number(await place.evaluate((node) => getComputedStyle(node).opacity)) > 0);
    await page.getByText("Getting Frog Hop ready.").waitFor({ state: "hidden" });
    assert.equal(await viewOf(page), "start");
  },
);

test("A game that did not start left the page waiting without a reason.", inBrowser, async (t) => {
  const serve = "echo 'The frogs are wet on {port}.' >&2; exit 3";
  const { round, page } = await openRoundPage(t, smallRound({ game: { ...withGame.game, serve } }));
  await press(page, "2 p");
  await page.getByText(/^Frog Hop did not start\..*The frogs are wet/).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  assert.equal(await viewOf(page), "answering");
  await page.keyboard.press("y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  assert.equal(wasPlayed(round, "ripples"), false);
});

test("A game that runs already is played, and goes on after the page", inBrowser, async (t) => {
  const port = String(await freePort());
  const running = spawn(process.execPath, [gameProgram, port], { stdio: "ignore" });
  t.after(() => running.kill());
  const { serve: _serve, ...game } = withGame.game;
  const address = game.address.replace("{port}", port);
  const { round, page } = await openRoundPage(t, smallRound({ game: { ...game, address } }));
  await press(page, "2 p");
  await page.frameLocator("iframe").getByText("begins").waitFor();
  await round.stop();
  assert.equal((await fetch(address)).status, 200);
});

test("The server of the game went on after the page was closed.", async () => {
  const round = openPracticeRound(smallRound(withGame));
  const home = await round.start();
  const { plan } = await openRound(home);
  const address = plan.game?.address ?? "";
  const reach = (): Promise<boolean> =>
    fetch(address).then(
      ({ ok }) => ok,
      () => false,
    );
  const end = Date.now() + 10_000;
  while (!(await reach()) && Date.now() < end) {
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(await reach(), true);
  await round.stop();
  assert.equal(await reach(), false);
});

test("A game that was left while it prepared began behind the pictures.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, smallRound(withSlowRipples));
  await press(page, "2 p");
  const game = page.frameLocator("iframe");
  await game.getByText("prepares ripples").waitFor({ state: "attached" });
  await page.keyboard.press("Escape");
  await game.locator("#done").getByText("ripples").waitFor({ state: "attached" });
  assert.equal(await game.locator("#does").textContent(), "rests");
  await press(page, "y 3");
  await page.getByRole("heading", { name: "Glints" }).waitFor();
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  assert.equal(wasPlayed(round, "ripples"), false);
});

test("A slow variant took the place of the one that was chosen after it.", inBrowser, async (t) => {
  const { page } = await openRoundPage(t, smallRound(withSlowRipples));
  await press(page, "3 p");
  await page.locator(".play.there").waitFor();
  await press(page, "2 3");
  const game = page.frameLocator("iframe");
  await game.locator("#done").getByText("glints ripples glints").waitFor({ state: "attached" });
  assert.equal(await game.locator("#does").textContent(), 'goes on as {"water":"glints"}');
});

test("A variant that failed looked like the one before it.", inBrowser, async (t) => {
  const [water, frog] = smallRound().questions;
  const [today, ripples, glints] = water.options;
  const options = [today, ripples, { ...glints, variant: { water: "missing" } }];
  const { round, page } = await openRoundPage(
    t,
    smallRound({ ...withGame, questions: [{ ...water, options }, frog] }),
  );
  await press(page, "2 p");
  await page.locator(".play.there").waitFor();
  await page.keyboard.press("3");
  await page.getByText("Nobody painted this water.").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "BODY");
  await page.keyboard.press("2");
  await page.locator(".play.there").waitFor();
  assert.equal(await page.getByText("Nobody painted this water.").isVisible(), false);
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  await page.keyboard.press("y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  assert.deepEqual([wasPlayed(round, "ripples"), wasPlayed(round, "glints")], [true, false]);
});
