import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { type TestContext, test } from "node:test";

import type { Page } from "playwright-core";

import { openRound } from "./fixtures/ask-page.ts";
import { inBrowser, openRoundPage, press } from "./fixtures/open-round.ts";
import { freePort, openPracticeRound, type PracticeRound } from "./fixtures/practice-round.ts";
import { gameProgram, smallRound, withGame } from "./fixtures/small-round.ts";
import { optionIn } from "./page/answer/answer.ts";

const [opensMenu, closesMenu] = ["[", "]"];
const withSlowRipples = {
  game: { ...withGame.game, serve: `${withGame.game.serve} ripples` },
};
const wasPlayed = (round: PracticeRound, option: string): boolean | undefined => {
  const answer = round.answer();
  return answer && optionIn(answer, { question: "water", option })?.wasPlayed;
};
const viewOf = (page: Page) => page.locator(".round").getAttribute("data-view");
async function startPlaying(t: TestContext): Promise<Page> {
  const { page } = await openRoundPage(t, smallRound(withGame));
  await press(page, "2 p");
  await page.frameLocator("iframe").getByText("begins").waitFor();
  return page;
}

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

test("While the game ran, no key led to the other options or back.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, smallRound(withGame));
  await press(page, "2 p");
  const game = page.frameLocator("iframe");
  await game.getByText('begins {"water":"ripples"} at rapids').waitFor();
  await page.getByText("Look at the water beside the frog.").first().waitFor();
  await press(page, "a 3");
  await game.getByText('goes on as {"water":"glints"}').waitFor();
  await page.getByRole("button", { name: "Start again" }).click();
  await game.getByText("obeys restart").waitFor();
  await page.keyboard.press("d");
  await game.locator("#keys").getByText("ad", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Glints" }).waitFor();
  await round.saved("water/glints", ({ wasPlayed }) => wasPlayed);
  assert.equal(await viewOf(page), "answering");
});

test("Options were seen and played at one moment only.", inBrowser, async (t) => {
  const [water, frog] = smallRound().questions;
  const [first] = water.options;
  const shows = [
    { name: "Bright", file: "pictures/ripples.png", moment: "noon" },
    { name: "Dark", file: "pictures/glints.png", moment: "dusk" },
  ];
  const moments = [
    { id: "noon", name: "Noon" },
    { id: "dusk", name: "Dusk" },
  ];
  const options = [
    { ...first, shows },
    { ...water.options[1], shows },
  ];
  const { page } = await openRoundPage(
    t,
    smallRound({ ...withGame, questions: [{ ...water, moments, options }, frog] }),
  );
  const pictureNow = () => page.locator(".beside .tile img:visible").first().getAttribute("src");
  await page.keyboard.press("a");
  const atNoon = await pictureNow();
  await page.keyboard.press("s");
  const atDusk = await pictureNow();
  await page.locator(".beside").getByText("Noon", { exact: true }).click();
  assert.notEqual(atDusk, atNoon);
  assert.equal(await pictureNow(), atNoon);

  await press(page, "s 2");
  await page.locator(".picture-name:visible").getByText("Dark").first().waitFor();
  await page.keyboard.press("p");
  await page.frameLocator("iframe").getByText("at rapids, dusk").waitFor();
});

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

test("The page promised that Esc leads back while the game needed it.", inBrowser, async (t) => {
  const page = await startPlaying(t);
  const back = page.getByRole("button", { name: "Back to the pictures" });
  await back.getByText("Esc").waitFor();
  await page.keyboard.press(opensMenu);
  await back.getByText("Esc").waitFor({ state: "hidden" });
  assert.equal(await back.isVisible(), true);
  await page.keyboard.press(closesMenu);
  await back.getByText("Esc").waitFor();
});

test(
  "While the game ran, its player read where to look and not how to play.",
  inBrowser,
  async (t) => {
    const [water, frog] = smallRound().questions;
    const whilePlaying = "You are the frog. Lean with A and D.";
    const { page } = await openRoundPage(
      t,
      smallRound({ ...withGame, questions: [{ ...water, whilePlaying }, frog] }),
    );
    await press(page, "2 p");
    const told = page.locator(".where-to-look:visible");
    await told.getByText(whilePlaying).waitFor();
    assert.deepEqual(await told.allInnerTexts(), [whilePlaying]);
  },
);

test("Escape ended the playing while something was open in the game.", inBrowser, async (t) => {
  const page = await startPlaying(t);
  const game = page.frameLocator("iframe");
  await page.keyboard.press(opensMenu);
  await page.getByRole("button", { name: "Back to the pictures" }).getByText("Esc").waitFor({
    state: "hidden",
  });
  await page.keyboard.press("Escape");
  await game.locator("#keys").getByText("[Escape", { exact: true }).waitFor();
  assert.equal(await viewOf(page), "playing");
  await press(page, `${closesMenu} Escape`);
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  assert.equal(await viewOf(page), "answering");

  await page.keyboard.press("p");
  await game.getByText("begins").waitFor();
  await page.keyboard.press(opensMenu);
  await page.getByRole("button", { name: "Back to the pictures" }).click();
  await game.getByText("rests").waitFor({ state: "attached" });
  await page.keyboard.press("p");
  await game.getByText("begins").waitFor();
  await page.locator(".play.there").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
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
  await page.keyboard.press("2");
  await page.locator(".play.there").waitFor();
  assert.equal(await page.getByText("Nobody painted this water.").isVisible(), false);
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  await page.keyboard.press("y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  assert.deepEqual([wasPlayed(round, "ripples"), wasPlayed(round, "glints")], [true, false]);
});
