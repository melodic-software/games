import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type AnsweredOption,
  answerTo,
  type DesignAnswer,
  optionIn,
  type Spot,
} from "../../core/answer.ts";
import { smallRound } from "../../node/fixtures/small-round.ts";
import { openDrafts, passingShelf, sortDrafts } from "./drafts.ts";
import { takeDraft, unsavedIn } from "./merge-draft.ts";

const place = { question: "water", option: "ripples" };
const ripples = (answer: DesignAnswer): AnsweredOption => optionIn(answer, place) as AnsweredOption;
function said(changedAt: number, own: Partial<AnsweredOption> = {}): DesignAnswer {
  const answer = { ...answerTo(smallRound(), "owner", null), changedAt };
  Object.assign(ripples(answer), own);
  return answer;
}

test("The refused copy of one window replaced newer answers at the next opening.", () => {
  const drafts = openDrafts(passingShelf(), "frog-1", "first");
  const refused = said(900, { verdict: "no", words: "Too white.", keep: "The outer ring." });
  drafts.keep(drafts.placeOf(1), { knows: [0], answer: refused });
  const saved = said(500, { verdict: "yes", words: "The color is right." });
  const { goesOn, toAsk } = sortDrafts(drafts.all(), saved);
  assert.equal(goesOn, undefined);
  assert.equal(toAsk.length, 1);
  assert.deepEqual(
    unsavedIn(refused, saved).map(({ said: words, saved: before }) => [words, before]),
    [
      ["No", "Yes"],
      ["Too white.", "The color is right."],
      ["The outer ring.", ""],
    ],
  );
  const { verdict, words, keep } = ripples(takeDraft(refused, saved));
  assert.deepEqual(
    [verdict, words, keep],
    ["no", "The color is right.\nToo white.", "The outer ring."],
  );
});

test("An older draft is shown too, not lost without a word", () => {
  const answer = said(100, { words: "Older, but never saved." });
  assert.equal(sortDrafts([{ place: "a", knows: [0], answer }], said(500)).toAsk.length, 1);
});

test("A draft goes on by itself when nobody else saved, and is forgotten when all of it is saved", () => {
  const saved = said(500, { words: "The color is right." });
  const answer = said(600, { words: "The color is right. The size is not." });
  const goesOn = { place: "a", knows: [0, 500], answer };
  const done = { place: "b", knows: [0], answer: saved };
  assert.deepEqual(sortDrafts([goesOn, done], saved), { goesOn, toAsk: [], done: [done] });
});

test("What was said about other options was saved for the new ones without a question.", () => {
  const shelf = passingShelf();
  const before = openDrafts(shelf, "frog-1", "first");
  before.keep(before.placeOf(1), { knows: [0], answer: said(900, { verdict: "yes" }) });
  const nothingSaved = said(0);
  const sorted = (edition: string) =>
    sortDrafts(openDrafts(shelf, "frog-1", edition).all(), nothingSaved);
  assert.equal(sorted("first").goesOn?.answer.changedAt, 900);
  assert.equal(sorted("second").goesOn, undefined);
  assert.equal(sorted("second").toAsk.length, 1);
});

test("Two windows, or two rounds, wrote over the drafts of each other.", () => {
  const shelf = passingShelf();
  const drafts = openDrafts(shelf, "frog-1", "first");
  drafts.keep(drafts.placeOf(1), { knows: [0], answer: said(1) });
  drafts.keep(drafts.placeOf(2), { knows: [0], answer: said(2) });
  const others = openDrafts(shelf, "frog-2", "first");
  others.keep(others.placeOf(1), { knows: [0], answer: said(3) });
  const times = () => drafts.all().map(({ answer }) => answer.changedAt);
  assert.deepEqual(times(), [2, 1]);
  drafts.drop(drafts.placeOf(2));
  assert.deepEqual(times(), [1]);
});

test("Spots of both windows are kept, also when both gave them the same number", () => {
  const spot = (words: string, across: number, means: Spot["means"]): Spot => ({
    id: 1,
    file: "a.png",
    shows: "Drawn A",
    point: [across, 50],
    means,
    words,
  });
  const draft = said(900, { spots: [spot("This ripple is good.", 20, "keep")] });
  const saved = said(500, { spots: [spot("Too smooth.", 70, null)] });
  assert.equal(unsavedIn(draft, saved).length, 1);
  assert.deepEqual(
    ripples(takeDraft(draft, saved)).spots.map(({ id, words, means }) => [id, words, means]),
    [
      [1, "Too smooth.", null],
      [2, "This ripple is good.", "keep"],
    ],
  );
});

test("A spot that only says to keep something is not lost with the window", () => {
  const spot = { id: 1, file: "a.png", shows: "Drawn A", point: [20, 50] } as const;
  const draft = said(900, { spots: [{ ...spot, point: [20, 50], means: "keep", words: "" }] });
  assert.equal(unsavedIn(draft, said(500)).length, 1);
});
