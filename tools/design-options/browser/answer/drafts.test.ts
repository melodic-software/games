import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type AnsweredOption,
  answerTo,
  type DesignAnswer,
  optionIn,
  type Spot,
} from "../../core/answer.ts";
import { changedRound, smallRound } from "../../node/fixtures/small-round.ts";
import { openDrafts, passingShelf, sortDrafts } from "./drafts.ts";
import { inOption } from "./edits.ts";
import { takeDraft, unsavedIn } from "./merge-draft.ts";
import { openSession } from "./session.ts";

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

test("Words for an option that was added after the draft was written vanished.", () => {
  const added = { question: "water", option: "foam" };
  const round = changedRound("today", "ripples", "glints", "foam");
  const saved = answerTo(round, "owner", said(500));
  const draft = said(600, { words: "Too white." });
  const session = openSession(takeDraft(draft, saved), () => undefined);
  session.write(inOption(added, (own) => Object.assign(own, { words: "Softer foam." })));
  assert.equal(optionIn(session.now, added)?.words, "Softer foam.");
  assert.equal(ripples(session.now).words, "Too white.");
});

test("Taken words for an option that the saved answer lacks were thrown away", () => {
  const spot: Spot = {
    id: 1,
    file: "a.png",
    shows: "Drawn A",
    point: [20, 50],
    means: null,
    words: "This ring.",
  };
  const draft = said(900, { verdict: "almost", words: "Too white.", spots: [spot] });
  const saved = answerTo(changedRound("today", "glints"), "owner", null);
  const glints = optionIn(saved, { question: "water", option: "glints" });
  Object.assign(glints as AnsweredOption, { spots: [{ ...spot, words: "Too bright." }] });
  const taken = takeDraft(draft, saved);
  const { verdict, words, spots } = ripples(taken);
  assert.deepEqual(
    [verdict, words, spots.map((one) => [one.id, one.words])],
    ["almost", "Too white.", [[2, "This ring."]]],
  );
  assert.equal(unsavedIn(draft, taken).length, 0);
});

test("Words for an option that no longer exists are shown, and can be taken", () => {
  const round = changedRound("today", "glints");
  const gone = { ...round, questions: round.questions.slice(1) };
  const saved = answerTo(gone, "owner", null);
  const draft = { place: "a", knows: [500], answer: said(900, { keep: "The outer ring." }) };
  const { toAsk, done } = sortDrafts([draft], saved);
  assert.deepEqual([toAsk, done], [[draft], []]);
  assert.deepEqual(
    unsavedIn(draft.answer, saved).map(({ said: words }) => words),
    ["The outer ring."],
  );
  const taken = takeDraft(draft.answer, saved);
  assert.equal(ripples(answerTo(gone, "owner", taken)).keep, "The outer ring.");
  assert.equal(
    taken.questions.find(({ id }) => id === "water")?.options.length,
    1,
    "What the draft says nothing about does not come back",
  );
});

test("Words counted as saved when they only stood inside another word.", () => {
  const draft = said(900, { words: "red", keep: "The ring." });
  const saved = said(500, { words: "bored", keep: "Not this. The ring." });
  assert.deepEqual(
    unsavedIn(draft, saved).map(({ said: words }) => words),
    ["red"],
  );
  assert.equal(ripples(takeDraft(draft, saved)).words, "bored\nred");
  assert.equal(ripples(takeDraft(saved, draft)).words, "red\nbored");
  assert.equal(ripples(takeDraft(draft, saved)).keep, "Not this. The ring.");
});

test("Sentences in another order counted as saved.", () => {
  const draft = said(900, { words: "Move left. Then right. Move left." });
  const saved = said(500, { words: "Then right. Move left." });
  assert.equal(unsavedIn(draft, saved).length, 1);
  assert.equal(ripples(takeDraft(draft, saved)).words, "Move left. Then right. Move left.");
  const turned = said(500, { words: "Move left. Now. Then right." });
  assert.equal(
    ripples(takeDraft(saved, turned)).words,
    "Move left. Now. Then right.\nThen right. Move left.",
  );
});
