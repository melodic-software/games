import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { answerTo, optionsOf } from "../core/answer.ts";
import { takenOver } from "../core/conflict-status.ts";
import type { DesignAnswer } from "../core/generated/design-answer.ts";
import { keepAnswers } from "./answer-files.ts";
import { smallRound } from "./fixtures/small-round.ts";

const round = "frog-1";
const edition = "first";
const folders: string[] = [];
after(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true }))));
async function newFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "design-answers-"));
  folders.push(folder);
  return folder;
}
const said = (changedAt: number, words = ""): DesignAnswer => ({
  ...answerTo(smallRound(), "owner", null),
  changedAt,
  words,
});
const historyIn = async (folder: string) =>
  (await readFile(join(folder, `${round}.history.jsonl`), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

test("A long answer was cut off, or replaced without a trace.", async () => {
  const folder = await newFolder();
  const answers = keepAnswers({ folder, round, edition });
  const { visit, answer: none } = await answers.open();
  assert.equal(none, null);
  const first = said(1);
  const second = said(2);
  const words = "Too clean.\nThe edges must crumble. ".repeat(400);
  Object.assign(optionsOf(second)[0] ?? {}, { verdict: "almost", words });
  await answers.save({ visit, edition, knows: [0], answer: first });
  await answers.save({ visit, edition, knows: [0, 1], answer: second });

  assert.deepEqual((await answers.open()).answer, second);
  assert.deepEqual(
    (await historyIn(folder)).map(({ answer }) => answer),
    [first, second],
  );
});

test("An older window or an unreadable answer changed the file.", async () => {
  const folder = await newFolder();
  const answers = keepAnswers({ folder, round, edition });
  const old = await answers.open();
  const { visit } = await answers.open();
  await answers.save({ visit, edition, knows: [0], answer: said(500, "Newer words.") });
  const late = { visit: old.visit, edition, knows: [0], answer: said(900, "From the old window.") };
  await assert.rejects(answers.save(late), { status: takenOver });
  const broken = { format: "something" } as unknown as DesignAnswer;
  await assert.rejects(answers.save({ visit, edition, knows: [0, 500], answer: broken }));
  const foreign = { ...said(901), round: "another-1" };
  await assert.rejects(answers.save({ visit, edition, knows: [0, 500], answer: foreign }));

  assert.equal((await answers.open()).answer?.words, "Newer words.");
  assert.deepEqual((await readdir(folder)).toSorted(), [`${round}.history.jsonl`, `${round}.json`]);
  const refused = (await historyIn(folder)).at(-1);
  assert.deepEqual([refused.refused, refused.answer.words], [true, "From the old window."]);
});

test("A page that stayed open while the program was started again could not save.", async () => {
  const folder = await newFolder();
  const old = await keepAnswers({ folder, round, edition }).open();
  const mine = await keepAnswers({ folder, round, edition }).open();
  const answers = keepAnswers({ folder, round, edition });
  await answers.save({ visit: mine.visit, edition, knows: [0], answer: said(500, "Newer words.") });
  const again = keepAnswers({ folder, round, edition });
  const late = { visit: old.visit, edition, knows: [0], answer: said(900) };
  await assert.rejects(again.save(late), { status: takenOver });
  await again.save({ visit: mine.visit, edition, knows: [500], answer: said(501, "Newer words.") });
});

test("After a start with other options, an older page saved its answer for them.", async () => {
  const folder = await newFolder();
  const old = await keepAnswers({ folder, round, edition }).open();
  const again = keepAnswers({ folder, round, edition: "second" });
  const late = { visit: old.visit, edition: old.edition, knows: [0], answer: said(900) };
  await assert.rejects(again.save(late), {
    status: takenOver,
    message: "The options have changed since this page was opened.",
  });
  assert.equal((await historyIn(folder)).at(-1).refused, true);
  assert.equal((await again.open()).answer, null);
});

test("An answer whose receipt was lost could not be sent again.", async () => {
  const answers = keepAnswers({ folder: await newFolder(), round, edition });
  const { visit } = await answers.open();
  await answers.save({ visit, edition, knows: [0], answer: said(1000) });
  await answers.save({ visit, edition, knows: [0, 1000], answer: said(1000) });
  await answers.save({ visit, edition, knows: [0, 1000], answer: said(1001) });
  assert.equal((await answers.open()).answer?.changedAt, 1001);
});

test("Practice began with what somebody had practiced before.", async () => {
  const folder = join(await newFolder(), "practice");
  const start = said(7, "To begin with.");
  const answers = keepAnswers({ folder, round, edition, everyOpeningStartsWith: start });
  const { visit } = await answers.open();
  await answers.save({ visit, edition, knows: [7], answer: said(8, "Practiced.") });
  assert.deepEqual((await answers.open()).answer, start);
});

test("What was said about something that is no longer asked was thrown away.", () => {
  const full = said(3, "Kept.");
  Object.assign(optionsOf(full)[1] ?? {}, { words: "About the ripples." });
  const [water, ...others] = smallRound().questions;
  const options = water.options.filter(({ id }) => id !== "ripples");
  const smaller = smallRound({ questions: [{ ...water, options }, ...others] });
  const answer = answerTo(smaller, "owner", full);
  assert.ok(optionsOf(answer).some(({ words }) => words === "About the ripples."));
});
