import assert from "node:assert/strict";
import test from "node:test";

import { type Answer, answerFrom, outcomeOf } from "./rank-page/answer.ts";
import { arrange, cellOf, hasFreeCorners } from "./rank-page/arrange.ts";
import { explainsKeys } from "./rank-page/explained-sets.ts";
import { fallenNumber, lateMeaning } from "./rank-page/late-key.ts";
import { shareByLuck } from "./rank-page/luck.ts";
import type { RevealedSet } from "./rank-page/messages.ts";
import { openSession } from "./rank-page/session.ts";
import { spaceIn } from "./rank-page/stage.ts";
import { likingOf, verdictOn } from "./rank-page/verdict.ts";
import { nameOf, numberKeys, placeName, questionFor } from "./rank-page/words.ts";

const pressing = (...pictures: string[]) =>
  pictures.map((picture) => ({ picture, favorite: false }));
const answer = (pictures: string[], ending: Answer["ending"] = null): Answer => ({
  presses: pressing(...pictures),
  ending,
});
const unanswered = (...pictures: string[]) => ({ pictures, answer: answer([]), at: 0 });

test("the last picture falls into place, whatever the number of pictures", () => {
  const places = (pictures: string[], ...pressed: string[]) => {
    const { state, ranked } = outcomeOf(pictures, answer(pressed));
    return [state, ranked.map(({ picture }) => picture).join("")];
  };
  assert.deepEqual(places(["a", "b", "c"], "b"), ["begun", "b"]);
  assert.deepEqual(places(["a", "b", "c"], "b", "c"), ["done", "bca"]);
  assert.deepEqual(places(["b", "c"], "c"), ["done", "cb"]);
  assert.deepEqual(places(["a", "b", "c", "d"], "d", "a"), ["begun", "da"]);
  assert.deepEqual(places(["a", "b", "c", "d"], "d", "a", "b"), ["done", "dabc"]);
  assert.deepEqual(places(["a"]), ["begun", ""], "a picture alone still waits for a key");
  assert.deepEqual(places(["a"], "a"), ["done", "a"]);
});

test("X refuses only what is left", () => {
  const { state, ranked, refused } = outcomeOf(["a", "b", "c"], answer(["b"], "none-left"));
  assert.deepEqual([state, ranked, refused], ["done", pressing("b"), ["a", "c"]]);
});

test("a saved ranking turns back into the keys that made it", () => {
  const answers = [
    answer([]),
    answer(["b"]),
    answer(["b", "c"]),
    answer(["b"], "none-left"),
    answer([], "none-left"),
    answer(["a"], "skip"),
  ];
  for (const one of answers) {
    assert.deepEqual(answerFrom(outcomeOf(["a", "b", "c"], one)), one);
  }
  assert.deepEqual(answerFrom(outcomeOf(["a"], answer(["a"]))), answer(["a"]));
});

test("every key can be undone, back to the first", () => {
  const session = openSession([unanswered("a", "b", "c"), unanswered("d", "e"), unanswered("f")]);
  const press = (picture: string) => session.press({ picture, favorite: false });
  assert.deepEqual([press("b"), press("b"), press("d")], [0, undefined, undefined]);
  assert.deepEqual([press("a"), session.current()], [0, 1]);
  assert.deepEqual([session.end("skip"), session.current()], [1, 2]);
  assert.deepEqual([press("f"), session.current()], [2, undefined]);
  assert.deepEqual([session.undo(), session.current()], [2, 2]);
  assert.deepEqual([session.undo(), session.current()], [1, 1]);
  assert.deepEqual([session.undo(), session.current()], [0, 0]);
  assert.deepEqual(session.answerOf(0), answer(["b"]));
  assert.deepEqual([session.undo(), session.undo(), session.current()], [0, undefined, 0]);
});

test("a key pressed by habit after a set is finished never touches the next set", () => {
  assert.equal(fallenNumber(["a", "b", "c"], pressing("b", "a")), 3);
  assert.equal(fallenNumber(["a"], pressing("a")), undefined, "a picture alone leaves none");
  const fallen = { set: 0, number: 3, at: 1000 };
  const third = { does: "press", number: 3 } as const;
  const refusing = { does: "none-left" } as const;
  assert.equal(lateMeaning(third, fallen, 1300), "confirms");
  assert.equal(lateMeaning(refusing, fallen, 1300), "refuses");
  assert.equal(lateMeaning({ does: "press", number: 1 }, fallen, 1300), "not-late");
  assert.equal(lateMeaning(third, fallen, 1700), "not-late", "time enough to judge the next set");
  assert.equal(lateMeaning(third, undefined, 1300), "not-late");
});

test("a late X refuses the last picture, and one undo goes back to choosing", () => {
  const session = openSession([unanswered("a", "b", "c"), unanswered("d", "e")]);
  session.press({ picture: "b", favorite: false });
  session.press({ picture: "a", favorite: false });
  assert.deepEqual([session.refuseFallen(0), session.current()], [0, 1]);
  assert.deepEqual(outcomeOf(["a", "b", "c"], session.answerOf(0)).refused, ["c"]);
  assert.deepEqual([session.undo(), session.current()], [0, 0]);
  assert.deepEqual(session.answerOf(0), answer(["b"]));
});

test("a session goes on where the last one ended, and undoes the newest set first", () => {
  const session = openSession([
    { pictures: ["a", "b"], answer: answer(["a"]), at: 20 },
    { pictures: ["c", "d"], answer: answer([], "skip"), at: 10 },
    unanswered("e", "f"),
  ]);
  assert.equal(session.current(), 2);
  assert.deepEqual([session.undo(), session.undo()], [0, 1]);
});

test("skipped sets can be asked again without losing the others", () => {
  const session = openSession([
    { pictures: ["a", "b"], answer: answer(["a"]), at: 1 },
    { pictures: ["c", "d"], answer: answer([], "skip"), at: 2 },
  ]);
  assert.equal(session.current(), undefined);
  assert.deepEqual(session.askSkippedAgain(), [1]);
  assert.equal(session.current(), 1);
  assert.deepEqual(session.answerOf(0), answer(["a"]));
});

test("pictures are as large as the screen allows, and never leave it", () => {
  const space = { gap: 10, number: 60 };
  const wide = { width: 1920, height: 1080 };
  const layoutOf = (count: number, shape: number) =>
    arrange(Array<number>(count).fill(shape), wide, space);
  assert.equal(layoutOf(3, 2 / 3).columns, 3, "tall pictures stand in one row");
  assert.equal(layoutOf(2, 3 / 2).columns, 2);
  assert.equal(layoutOf(3, 3 / 2).columns, 2, "wide ones would be small in one row");
  assert.equal(layoutOf(4, 3 / 2).columns, 2);
  for (const room of [wide, { width: 1280, height: 720 }, { width: 900, height: 1400 }]) {
    for (const count of [1, 2, 3, 4, 5]) {
      for (const shape of [2 / 3, 1, 3 / 2, 16 / 9]) {
        const { columns, number, width, height } = arrange(
          Array<number>(count).fill(shape),
          room,
          space,
        );
        const beside = number === "beside" ? space.number : 0;
        const rows = Math.ceil(count / columns);
        assert.ok(columns * (width + beside) + (columns + 1) * space.gap <= room.width);
        assert.ok(rows * (height + space.number - beside) + (rows + 1) * space.gap <= room.height);
      }
    }
  }
});

const revealed = (places: Record<string, number>, favorite = ""): RevealedSet => ({
  name: "any-1",
  state: "done",
  pictures: Object.entries(places).map(([maker, place]) => ({
    id: maker,
    maker,
    place,
    favorite: maker === favorite,
  })),
});

test("A lead that was only luck was taken for skill.", () => {
  const two = ["ink", "chalk"];
  assert.equal(shareByLuck([two, two], 1, Math.random), 1, "someone always wins one");
  const allTen = shareByLuck(Array<string[]>(10).fill(two), 10, Math.random);
  assert.ok(allTen < 0.02, `${allTen}`);
  assert.ok(shareByLuck([two], 2, Math.random) > 0, "tries can never show that luck is impossible");
  const once = revealed({ ink: 1, chalk: 2 });
  const nothing = revealed({ ink: 0, chalk: 0 });
  const { headline, proof, rest } = verdictOn([once, nothing]);
  assert.equal(headline, "Ink came first in 1 of 1 set.");
  assert.match(proof, /almost every time. So this says almost nothing/);
  assert.equal(rest, "Nothing was good enough in 1 set.");
  const tied = verdictOn([once, revealed({ "pen-plotter": 1, ink: 2 })]);
  assert.equal(tied.headline, "No maker leads.");
  assert.equal(tied.proof, "Ink and Pen plotter each came first in 1 of 2 sets.");
  assert.equal(verdictOn([nothing]).headline, "No maker came first.");
  const apart = [revealed({ ink: 1 }), revealed({ chalk: 1 })];
  assert.equal(verdictOn(apart).headline, "No set had pictures by two makers.");
});

test("A maker won against itself.", () => {
  const pictures = [1, 2, 3].map((place) => ({
    id: `${place}`,
    maker: "claude-drawing",
    place,
    favorite: false,
  }));
  const own: RevealedSet = { name: "any-1", state: "done", pictures };
  const alone = verdictOn([own, { ...own, state: "skipped" }]);
  assert.deepEqual(alone, {
    headline: "All of these are by Claude drawing.",
    proof: "",
    rest: "You skipped 1 set.",
  });
  const { headline } = verdictOn([own, revealed({ ink: 1, "claude-drawing": 2 })]);
  assert.equal(headline, "Ink came first in 1 of 1 set.");
});

test("A skipped set counted as a win.", () => {
  const skipped: RevealedSet = { ...revealed({ ink: 1, chalk: 0 }), state: "skipped" };
  const { headline, rest } = verdictOn([skipped, revealed({ chalk: 1, ink: 2 }), skipped]);
  assert.equal(headline, "Chalk came first in 1 of 1 set.");
  assert.equal(rest, "You skipped 2 sets.");
  assert.equal(verdictOn([skipped]).headline, "No maker came first.");
});

test("sets are grouped by what the keys said, not by a made-up score", () => {
  assert.equal(likingOf(revealed({ ink: 1, chalk: 2 }, "chalk")), "favorite");
  assert.equal(likingOf(revealed({ ink: 1, chalk: 2 })), "kept");
  assert.equal(likingOf(revealed({ ink: 1, chalk: 0 })), "partly");
  assert.equal(likingOf(revealed({ ink: 0, chalk: 0 })), "refused");
  assert.equal(likingOf({ ...revealed({ ink: 1, chalk: 0 }), state: "skipped" }), "skipped");
});

test("a number stays nearest to its own picture, and pictures stay in the middle", () => {
  const room = { width: 1600, height: 850 };
  const space = spaceIn({ width: 1600, height: 900 });
  const three = arrange([1.5, 1.5, 1.5], room, space);
  assert.deepEqual([three.columns, three.number], [2, "beside"]);
  assert.equal(cellOf(three, space).width, three.width + 2 * space.number, "as wide on both sides");
  assert.ok(2 * cellOf(three, space).width + 3 * space.gap <= room.width);
  assert.ok(2 * three.height + 3 * space.gap <= room.height);
});

test("the guide lies in free corners, and takes room only where there are none", () => {
  const corner = { width: 250, height: 130 };
  const isFree = (count: number, height = 850): boolean => {
    const room = { width: 1600, height };
    const space = spaceIn({ width: 1600, height: 900 });
    const shapes = Array.from({ length: count }, () => 1.5);
    return hasFreeCorners(count, arrange(shapes, room, space), { room, space, corner });
  };
  assert.deepEqual(
    [1, 2, 3, 4, 6].map((count) => isFree(count)),
    [false, true, true, false, false],
  );
});

test("A picture alone came late, and nothing said that X means no.", () => {
  const explained = (...counts: number[]) => {
    const sets = counts.map((pictures) => ({ pictures, wasOpen: true }));
    return sets.map((_set, index) => explainsKeys(index, sets));
  };
  assert.deepEqual(explained(3, 2, 3, 1, 3), [true, true, true, true, false]);
  assert.deepEqual(explained(1, 1, 1, 1, 2), [true, true, true, false, true]);
  const answeredBefore = { pictures: 3, wasOpen: false };
  const sets = [...Array(4).fill(answeredBefore), { pictures: 3, wasOpen: true }];
  assert.equal(explainsKeys(4, sets), true, "whoever comes back sees the keys again");
});

test("the page asks one question at a time, and names places in words", () => {
  const ask = (count: number, pressed: string[], favorite = false) =>
    questionFor(count, answer(pressed), favorite);
  assert.equal(ask(3, []), "Which do you like best?");
  assert.equal(ask(3, ["b"]), "Which is next best?");
  assert.equal(ask(3, [], true), "Best, and a favorite?");
  assert.equal(ask(1, []), "Do you like it?");
  assert.deepEqual([1, 2, 3, 4, 11].map(placeName), ["1st", "2nd", "3rd", "4th", "11th"]);
  assert.equal(placeName(0), "Rejected");
  assert.equal(nameOf("brass-orchard-1"), "Brass orchard 1");
  assert.deepEqual([1, 3].map(numberKeys), ["1", "1\u20133"]);
});
