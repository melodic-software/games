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
import { dropSilentSpot, hasSilentSpot, inOption, turnMeaning } from "./edits.ts";
import { openSession } from "./session.ts";

const place = { question: "water", option: "ripples" };
const ripples = (answer: DesignAnswer): AnsweredOption => optionIn(answer, place) as AnsweredOption;
const open = () => openSession(answerTo(smallRound(), "owner", null), () => undefined);
const spot = (file: string, words: string): Spot => ({
  id: 1,
  file,
  shows: file,
  point: [10, 20],
  means: null,
  words,
});

test("Undo threw away the words that were written after the choice.", () => {
  const session = open();
  session.choose(place, (answer) => {
    ripples(answer).verdict = "no";
  });
  session.write((answer) => {
    Object.assign(ripples(answer), {
      words: "Too white.",
      keep: "The outer ring.",
      wasPlayed: true,
    });
  });
  assert.deepEqual(session.undo(), place);
  const { verdict, words, keep, wasPlayed } = ripples(session.now);
  assert.deepEqual(
    [verdict, words, keep, wasPlayed],
    [null, "Too white.", "The outer ring.", true],
  );
  assert.equal(session.canUndo, false);
});

test("Every change is newer than the one before, also within one millisecond", () => {
  const session = open();
  const times = [1, 2, 3].map(() => {
    session.write((answer) => {
      answer.words += "a";
    });
    return session.now.changedAt;
  });
  assert.deepEqual(
    times,
    [...new Set(times)].toSorted((one, other) => one - other),
  );
});

test("Undoing a choice keeps the spots that were marked after it", () => {
  const session = open();
  session.choose(place, (answer) => {
    ripples(answer).verdict = "yes";
  });
  session.write((answer) => {
    ripples(answer).spots.push(spot("one.png", "Too smooth."));
  });
  session.undo();
  assert.equal(ripples(session.now).verdict, null);
  assert.deepEqual(
    ripples(session.now).spots.map(({ words }) => words),
    ["Too smooth."],
  );
});

test("A spot that comes back beside a newer one keeps its own words", () => {
  const session = open();
  session.write((answer) => {
    ripples(answer).spots.push(spot("old.png", "Old words"));
  });
  session.choose(place, (answer) => {
    ripples(answer).spots = [];
  });
  session.write((answer) => {
    ripples(answer).spots.push(spot("new.png", "New words"));
  });
  session.undo();
  const { spots } = ripples(session.now);
  assert.deepEqual(
    spots.map(({ words }) => words),
    ["Old words", "New words"],
  );
  assert.equal(new Set(spots.map(({ id }) => id)).size, 2);
});

test("A finished round is open again as soon as something is changed", () => {
  const session = open();
  session.write((answer) => {
    answer.isFinished = true;
  });
  assert.equal(session.now.isFinished, true);
  session.write((answer) => {
    answer.words = "One more thing.";
  });
  assert.equal(session.now.isFinished, false);
});

test("A spot that says nothing is dropped, and one that only means something stays", () => {
  const session = open();
  session.write(inOption(place, (own) => own.spots.push(spot("one.png", ""))));
  assert.equal(hasSilentSpot(session.now, 1), true);
  session.write(turnMeaning(1, "keep"));
  assert.equal(hasSilentSpot(session.now, 1), false);
  session.write(turnMeaning(1, "keep"));
  session.write(dropSilentSpot(1));
  assert.deepEqual(ripples(session.now).spots, []);
});

test("Undo keeps the words of an option that came with the undone choice", () => {
  const whole = answerTo(smallRound(), "owner", null);
  const start = structuredClone(whole);
  for (const question of start.questions) {
    question.options = question.options.filter(({ id }) => id !== place.option);
  }
  const session = openSession(start, () => undefined);
  session.choose({ question: "water", option: "glints" }, (answer) => {
    Object.assign(ripples(whole), {
      verdict: "no",
      words: "Too white.",
      spots: [spot("one.png", "This ring.")],
    });
    answer.questions = whole.questions;
  });
  session.undo();
  const { verdict, words, spots } = ripples(session.now);
  assert.deepEqual(
    [verdict, words, spots.map((one) => one.words)],
    [null, "Too white.", ["This ring."]],
  );
});
