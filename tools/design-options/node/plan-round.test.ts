import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { openPictureCopies } from "@melodic-software/image-resizing";

import type { DesignRound } from "../core/generated/design-round.ts";
import { paintPicture } from "./fixtures/paint-image.ts";
import { roundOfPages } from "./fixtures/small-pages.ts";
import { smallRound, withGame } from "./fixtures/small-round.ts";
import { planOf } from "./plan-round.ts";
import { mistakesIn } from "./round-mistakes.ts";

const folder = mkdtempSync(join(tmpdir(), "look-plan-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const file = join(folder, "gray.png");
writeFileSync(
  file,
  paintPicture({ width: 64, height: 36 }, () => [90, 90, 90]),
);
const given = {
  by: "owner",
  folder,
  isPractice: false,
  copies: openPictureCopies(join(folder, "copies")),
};
const example: DesignRound = JSON.parse(
  readFileSync(join(import.meta.dirname, "../schemas/examples/design-round.example.json"), "utf8"),
);

test("A round with a missing picture or a name given twice opened all the same.", async () => {
  assert.equal(mistakesIn(example).length, 4);
  const [water, frog] = smallRound().questions;
  const twice = smallRound({ questions: [water, water, frog] });
  const mistakes = mistakesIn(twice).join("\n");
  assert.match(mistakes, /“water” is there twice as the id of a question/);
  assert.match(
    mistakes,
    /ripples\.png is not there\. It is named in option ripples of question water/,
  );
  await assert.rejects(planOf(twice, given), /This round cannot be shown yet/);
});

test("Words for a moment that the question does not have are a mistake", () => {
  const [water] = smallRound().questions;
  const [first, ...others] = water?.options ?? [];
  const options = [{ ...first, aboutAt: { storm: "High waves." } }, ...others];
  const mistakes = mistakesIn(smallRound({ questions: [{ ...water, options }] }));
  assert.match(mistakes.join("\n"), /no moment “storm”, but words in option/);
});

test("A game that is started here says where its port goes, and one that runs says none", () => {
  const isMistake = (game: object): boolean =>
    mistakesIn(smallRound({ game: { name: "Frog Hop", ...game } })).some((one) =>
      one.includes("{port}"),
    );
  assert.equal(isMistake({ address: "http://localhost:4000/", serve: "npm start" }), true);
  assert.equal(isMistake({ address: "http://localhost:{port}/" }), true);
  assert.equal(isMistake({ address: "http://localhost:4000/" }), false);
});

test("Only options with a variant can be played, and only when the round has a game", async () => {
  const option = { id: "a", name: "A", about: "One.", shows: [{ name: "Drawn", file }] };
  const options = [
    { ...option, variant: { look: 1 } },
    { ...option, id: "b", name: "B" },
  ];
  const round = smallRound({
    questions: [{ id: "q", question: "Which?", asks: "This?", options }],
  });
  const canPlay = async (one: DesignRound): Promise<readonly boolean[]> => {
    const { plan } = await planOf(one, given);
    return plan.questions[0]?.options.map(({ canBePlayed }) => canBePlayed) ?? [];
  };
  const game = { name: "Frog Hop", address: "http://localhost:4000/" };
  assert.deepEqual(await canPlay(round), [false, false]);
  assert.deepEqual(await canPlay({ ...round, game }), [true, false]);
});

test("A crop or a close-up of a page was left out without a word.", () => {
  const piece = { left: 0, top: 0, width: 0.5, height: 0.5 };
  const about = (round: DesignRound): string =>
    mistakesIn(round)
      .filter((one) => !one.includes("is not there"))
      .join("\n");
  const round = roundOfPages();
  const [question] = round.questions;
  const [harbor] = question.options;
  const cropped = { ...harbor, shows: [{ ...harbor.shows[0], crop: piece }] };
  const asking = (more: object) => roundOfPages({ questions: [{ ...question, ...more }] });
  assert.equal(about(round), "");
  assert.match(
    about(roundOfPages({ crop: piece })),
    /^A page is always shown whole, so this round/,
  );
  assert.match(about(asking({ closeUp: piece })), /^A page has no close-up, so question page/);
  assert.match(
    about(asking({ options: [cropped] })),
    /^A page is always shown whole, so pages\/harbor\.html cannot have a crop in option harbor/,
  );
  const [water] = smallRound().questions;
  const ofPictures = smallRound({ crop: piece, questions: [{ ...water, closeUp: piece }] });
  assert.equal(about(ofPictures), "");
});

test("After a change of the round file, an old address led to another show.", async () => {
  const option = { about: "One.", shows: [{ name: "Drawn", file }] };
  const roundOf = (...ids: readonly string[]) => {
    const options = ids.map((id) => ({ ...option, id, name: id }));
    return smallRound({ questions: [{ id: "q", question: "Which?", asks: "This?", options }] });
  };
  const addresses = async (...ids: readonly string[]): Promise<string[]> => {
    const { questions } = (await planOf(roundOf(...ids), given)).plan;
    const options = questions.flatMap((question) => question.options);
    return options.flatMap(({ shows }) => shows.map(({ address }) => address));
  };
  const first = await addresses("a", "b");
  assert.deepEqual(await addresses("a", "b"), first, "the same round keeps its addresses");
  assert.ok((await addresses("b", "a")).every((address) => !first.includes(address)));
});

test("In a round with a game, a page moved its frame to the address of the game.", () => {
  const mistakes = (more?: object): string => mistakesIn(roundOfPages(more)).join("\n");
  assert.match(mistakes(withGame), /^A round with a game cannot show a page\./);
  assert.doesNotMatch(mistakes(), /game/);
});
