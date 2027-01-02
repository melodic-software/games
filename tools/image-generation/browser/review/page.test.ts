import assert from "node:assert/strict";
import test from "node:test";

import type { Drafts } from "@melodic-software/design-system";

import { dropDraft, keepDraft, withDraft } from "./drafts.ts";
import type { NamedRound, Verdict } from "./messages.ts";
import { Judging, judgmentOf } from "./session.ts";
import { roundWords } from "./strings.ts";
import { headlineOf, whatIsNext } from "./summary.ts";
import { lettersOnTable } from "./visible-images.ts";

const pictureOf = (mark: string) => ({ mark, shape: 1.5, note: "" });
const subject = { kind: "place", kindInWords: "Place", subject: "Brass orchard", number: 1 };
const round = {
  ...{ ...subject, name: "brass-orchard-1", words: "", missing: 0, remark: "" },
  pictures: [pictureOf("one"), pictureOf("two")],
};
const verdictsOf = (judging: Judging) => judging.round.pictures.map(({ verdict }) => verdict);
const nothing = (): void => undefined;

test("taking back a verdict also gives the former best its verdict again, and keeps the words", () => {
  const judging = new Judging([round], nothing);
  judging.judge("best");
  judging.goLetter("B");
  judging.write("Better trees.");
  judging.judge("best");
  assert.deepEqual(verdictsOf(judging), ["usable", "best"]);
  judging.goLetter("A");
  judging.takeBack();
  assert.deepEqual(verdictsOf(judging), ["best", undefined]);
  assert.equal(judging.step.letter, "B");
  assert.equal(judging.picture?.note, "Better trees.");
  judging.takeBack();
  assert.deepEqual(verdictsOf(judging), [undefined, undefined]);
  assert.equal(judging.canTakeBack, false);
});

test("a round where none was good enough can be taken back in one step", () => {
  const judging = new Judging([round], nothing);
  judging.judge("rejected");
  judging.rejectAll();
  judging.takeBack();
  assert.deepEqual(verdictsOf(judging), ["rejected", undefined]);
});

test("the way on leads through every round, and to the generators only when a best is chosen", () => {
  const later = { ...round, name: "brass-orchard-2", number: 2 };
  const judging = new Judging([round, later], nothing);
  const goOn = (): void => {
    assert.ok(judging.next && judging.next !== "names");
    judging.go(judging.next.step);
  };
  judging.judge("usable");
  goOn();
  judging.judge("rejected");
  goOn();
  assert.equal(judging.next, undefined, "one of them is usable, and none is the best");
  judging.judge("best", "A");
  goOn();
  assert.deepEqual(judging.step, { round: 1, letter: "A" });
  judging.rejectAll();
  assert.equal(judging.next, "names");
});

test("what was said about a round comes back in any order, until the round is saved", () => {
  const kept = new Map<string, string>();
  const drafts: Pick<Drafts, "draftOf" | "putDraft" | "dropDraft"> = {
    draftOf: (key) => kept.get(key) ?? "",
    putDraft: (key, words) => kept.set(key, words),
    dropDraft: (key, words) => kept.get(key) === words && kept.delete(key),
  };
  const judging = new Judging([round], (edited) => keepDraft(drafts, edited));
  judging.judge("best");
  judging.write("Good trees.");
  const other = { ...round, pictures: round.pictures.toReversed() };
  assert.deepEqual(
    withDraft(drafts, other).pictures.map(({ mark, verdict, note }) => [mark, verdict, note]),
    [
      ["two", undefined, ""],
      ["one", "best", "Good trees."],
    ],
  );
  const saved = { name: round.name, ...judgmentOf(judging.round) };
  judging.write("Good trees, bad light.");
  dropDraft(drafts, saved);
  assert.equal(kept.size, 1, "what was written while it was saved stays");
  dropDraft(drafts, { name: round.name, ...judgmentOf(judging.round) });
  assert.deepEqual(withDraft(drafts, round), round);
});

test("One picture was on the screen while the switch said All.", () => {
  const letters = ["A", "B", "C"];
  const all = { letters, chosen: undefined, rival: undefined, best: "B", count: 3 };
  const seen = (changed: object) => lettersOnTable({ ...all, isHonoring: false, ...changed });
  assert.deepEqual(seen({ isHonoring: true }), ["B"]);
  assert.deepEqual(seen({}), letters, "and All brings them back");
  assert.deepEqual(seen({ count: 1, chosen: "C" }), ["C"]);
  assert.deepEqual(seen({ count: 1 }), ["B"]);
  assert.deepEqual(seen({ count: 1, best: undefined }), ["A"]);
  assert.deepEqual(seen({ count: 2, chosen: "C", rival: "A" }), ["A", "C"]);
});

test("the end names the generator with the most best pictures, and says what follows", () => {
  const named = (...verdicts: Verdict[]): NamedRound => ({
    ...{ ...subject, remark: "" },
    pictures: verdicts.map((verdict, index) => ({
      ...pictureOf(`${index}`),
      ...{ verdict, generator: index === 0 ? "Ink" : "Chalk" },
    })),
  });
  const rounds = [
    named("best", "rejected"),
    named("best", "usable"),
    named("rejected", "rejected"),
  ];
  assert.equal(headlineOf(rounds), "Ink made the best picture in 2 of 3 rounds");
  assert.equal(headlineOf(rounds.slice(2)), "No picture was good enough");
  assert.equal(headlineOf(rounds.slice(0, 1)), "Ink made the best picture");
  assert.equal(
    headlineOf([named("best", "rejected"), named("rejected", "best")]),
    "Ink and Chalk each made the best picture in 1 of 2 rounds",
  );
  assert.deepEqual(rounds.map(whatIsNext), [
    "This one goes on.",
    "The 2 that you kept can be joined into one.",
    "Nothing goes on from here. Your notes say what to ask for next time.",
  ]);
  assert.equal(roundWords({ ...subject, number: 2 }), "Place: Brass orchard, round 2");
});
