import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { personAt } from "@melodic-software/screen-feedback/fixtures/person.ts";
import type { Page } from "playwright-core";

import { boxesOf, inBrowser, openPage, openRoundPage, press } from "../node/fixtures/open-round.ts";
import { longRound, smallRound, withGame } from "../node/fixtures/small-round.ts";
import { openPracticeRound } from "../node/fixtures/temporary-round.ts";

const clickPicture = (page: Page): Promise<void> => page.mouse.click(400, 300);
const example = (format: string): string =>
  join(import.meta.dirname, `../schemas/examples/${format}.example.json`);

test("What a person said was heard only when the page was closed.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await page.getByRole("button", { name: "Begin" }).click();
  await press(page, "2 n");
  await round.heard(({ data }) => data.option === "ripples" && data.verdict === "no");
  const [first] = round.events();
  assert.deepEqual(
    [first?.name, first?.data.answered, first?.data.of],
    ["design-round.answered", 1, 4],
  );
  assert.equal(first?.data.file, round.answerFile);

  await page.keyboard.press("w");
  await page.keyboard.type("Too many rings.\nI lose the frog.");
  await page.keyboard.press("Escape");
  await round.saved("water/ripples", ({ words }) => words === "Too many rings.\nI lose the frog.");
  await page.keyboard.press("r");
  await page.getByRole("button", { name: "Finish this round" }).click();
  await round.heard(({ name }) => name === "design-round.finished");
  await page.getByText("This round is finished").waitFor();
  assert.equal(round.answer()?.isFinished, true);
  await round.stop();
  assert.deepEqual(
    round.events().map(({ name }) => name),
    [
      "design-round.answered",
      "design-round.answered",
      "design-round.finished",
      "design-round.closed",
    ],
  );
});

test("Nobody knew what became of a part that they wanted to keep.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await page.keyboard.press("2");
  await page.getByText("Stays, even after a No.").waitFor();
  await page.keyboard.press("k");
  await page.keyboard.type("The outer ring.");
  await page.keyboard.press("Escape");
  await clickPicture(page);
  const person = await personAt(page);
  await person.write("This one.");
  await person.press("Keep this");
  await round.saved("water/ripples", ({ keep, spots: [spot] }) => {
    return keep === "The outer ring." && spot?.means === "keep" && spot.words === "This one.";
  });
  await person.press("Add");
  await person.seesNoKey("Add");
  await page.keyboard.press("r");
  await page.getByRole("heading", { name: "What you keep" }).waitFor();
  assert.equal(await page.getByText("from Ripples").count(), 2);
});

test("Several questions could only be answered in one order.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await page.getByRole("button", { name: "2. Which frog?" }).click();
  await press(page, "2 y");
  await round.saved("frog/spotted", ({ verdict }) => verdict === "yes");
  await page.keyboard.press("PageUp");
  await page.getByRole("heading", { name: "What does the water look like?" }).waitFor();
  await press(page, "3 u");
  await round.saved("water/glints", ({ verdict }) => verdict === "almost");

  await page.reload();
  await page.getByText("2 of 4 answered").waitFor();
  await page.getByRole("button", { name: "Go on" }).click();
  await page.getByText("Question 1 of 2").waitFor();
  await page.keyboard.press("Backspace");
  assert.deepEqual(round.verdicts(), { "water/glints": "almost", "frog/spotted": "yes" });
});

test("Two loud buttons stood side by side, and one of them led backward.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, smallRound(withGame));
  const loud = (): Promise<string[]> => page.locator(".button.go:visible").allInnerTexts();
  const isOnly = async (words: RegExp): Promise<void> => {
    const found = await loud();
    assert.equal(found.length, 1, found.join(", "));
    assert.match(found[0] ?? "", words);
  };
  await isOnly(/Begin/);
  await page.keyboard.press("2");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  await isOnly(/Play it/);
  await page.keyboard.press("y");
  await round.saved("water/ripples", ({ verdict }) => verdict === "yes");
  await isOnly(/Next/);
  await page.keyboard.press("p");
  await page.getByRole("button", { name: "Back to the pictures" }).waitFor();
  assert.deepEqual(await loud(), []);
  await press(page, "Escape r");
  await isOnly(/Finish this round/);
});

test("A choice by mistake could not be undone.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await press(page, "3 n");
  await round.saved("water/glints", ({ verdict }) => verdict === "no");
  await page.keyboard.press("Backspace");
  await round.saved("water/glints", ({ verdict }) => verdict === null);
  assert.deepEqual(round.verdicts(), {});
  assert.equal(await page.locator('.verdict[aria-pressed="true"]').count(), 0);
});

test("Words were lost when the program behind the page had ended.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await press(page, "2 w");
  await page.keyboard.type("Written before.");
  await round.saved("water/ripples", ({ words }) => words === "Written before.");
  await round.stop();
  await page.keyboard.type(" And after.");
  await page.locator(".trouble:not([hidden])").waitFor();

  await round.start();
  await page.reload();
  await round.saved("water/ripples", ({ words }) => words === "Written before. And after.");
  await page.keyboard.press("2");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  const field = page.locator(".answer textarea").first();
  assert.equal(await field.inputValue(), "Written before. And after.");
});

test("Practice changed what a person had really said.", inBrowser, async (t) => {
  const round = openPracticeRound();
  const real = '{"this is": "what somebody really said"}';
  round.put(round.answerFile, real);
  await assert.rejects(
    round.start("--begin-with", example("design-answer")),
    /only for --practice/,
  );

  const page = await openPage(t, await round.start("--practice"));
  await press(page, "2 y");
  await round.heard(({ data }) => data.verdict === "yes");
  await page.getByText("Practice, not kept").waitFor();
  await round.stop();
  assert.equal(readFileSync(round.answerFile, "utf8"), real);
  assert.deepEqual(readdirSync(dirname(round.answerFile)), ["frog-1.json"]);
});

test("A round that began with an earlier answer did not show its spots.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t);
  await press(page, "2 u");
  await clickPicture(page);
  const person = await personAt(page);
  await person.write("Less of this.");
  await person.press("Change this");
  await round.saved("water/ripples", ({ spots: [spot] }) => spot?.means === "change");
  await round.stop();
  await round.start("--practice", "--begin-with", round.answerFile);
  await page.reload();
  await page.getByText("1 of 4 answered").waitFor();
  await page.keyboard.press("2");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  await person.shows(["1"]);
  const { x, y } = await person.pinAt("1");
  await page.mouse.click(x, y);
  assert.equal(await person.words("Comment"), "Less of this.");
});

test("A round could not have more than nine questions.", inBrowser, async (t) => {
  const { round, page } = await openRoundPage(t, longRound(30));
  await page.getByText("0 of 60 answered").waitFor();
  const last = page.getByRole("button", { name: "30. Which frog lives in pool 30?" });
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await page.getByText("Question 30 of 30").waitFor();
  const steps = await boxesOf(page, ".step");
  const [line] = await boxesOf(page, ".strip-line");
  assert.equal(steps.length, 30);
  assert.ok(line && steps.every(({ right }) => right <= line.right), "every bar is in its line");
  await press(page, "2 y");
  await round.saved("frog-30/spotted", ({ verdict }) => verdict === "yes");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Orange" }).waitFor();
  await press(page, "n Enter");
  await page.getByText("Question 1 of 30").waitFor();
  await page.keyboard.press("r");
  await page.getByText("Still open: 58.").waitFor();
  await page.getByRole("button", { name: "Finish this round" }).click();
  await page.getByText("This round is finished").waitFor();
  const [change] = await boxesOf(page, ".ending-words .button");
  assert.ok(change && change.bottom <= 720, "the last page fits, with 30 lines");
});
