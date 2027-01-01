import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { openPictureCopies } from "@melodic-software/image-resizing";

import type { DesignRound } from "../core/generated/design-round.ts";
import { paintPicture } from "./fixtures/paint-image.ts";
import { blindRound, smallRound } from "./fixtures/small-round.ts";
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

test("A picture that cannot be read was found only on the page, as a letter with nothing to see.", async () => {
  const locked = join(folder, "locked.png");
  const noFile = join(folder, "folder.png");
  writeFileSync(locked, "secret");
  chmodSync(locked, 0);
  mkdirSync(noFile);
  const canReadAll = process.getuid?.() === 0;
  const broken = canReadAll ? [noFile] : [noFile, locked];
  for (const roundWith of [smallRound, blindRound]) {
    for (const own of broken) {
      const option = { id: "a", name: "A", about: "One.", shows: [{ name: "Drawn", file: own }] };
      const options = [option, { ...option, id: "b", shows: [{ name: "Drawn", file }] }];
      const round = roundWith({ questions: [{ id: "q", question: "Which?", asks: "?", options }] });
      const expected = `${own} cannot be read. It is named in option a of question q.`;
      assert.deepEqual(mistakesIn(round), [expected]);
      await assert.rejects(planOf(round, given), /This round cannot be shown yet/);
    }
  }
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

test("A blind round opened with a game, with today's state or with nothing to compare.", () => {
  const isAboutBlind = (one: string): boolean => one.includes("blind round");
  const mistakesOf = (more: object): string[] => mistakesIn(blindRound(more)).filter(isAboutBlind);
  assert.deepEqual(mistakesOf({}), []);
  const game = { name: "Frog Hop", address: "http://localhost:4000/" };
  assert.match(mistakesOf({ game }).join(), /cannot have a game/);
  const [water] = blindRound().questions;
  const [first, second] = water?.options ?? [];
  const withOptions = (...options: object[]): string =>
    mistakesOf({ questions: [{ ...water, options }] }).join();
  assert.match(withOptions({ ...first, isToday: true }, { ...second }), /marked with isToday/);
  assert.match(withOptions({ ...first }), /Question water needs at least two options/);
  assert.deepEqual(mistakesIn(smallRound({ game })).filter(isAboutBlind), []);
});
