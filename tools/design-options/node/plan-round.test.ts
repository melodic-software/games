import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { openPictureCopies } from "@melodic-software/image-resizing";

import type { DesignRound } from "../core/generated/design-round.ts";
import { paintPicture } from "./fixtures/paint-image.ts";
import { roundOfPages } from "./fixtures/small-pages.ts";
import { blindRound, smallRound, withGame } from "./fixtures/small-round.ts";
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

test("Without a copy, a blind round showed what was cut away from a picture.", async () => {
  const shows = [{ name: "Drawn", file, crop: { left: 0, top: 0, width: 1, height: 0.5 } }];
  const options = ["a", "b"].map((id) => ({ id, name: id, about: "One.", shows }));
  const questions = [{ id: "q", question: "Which?", asks: "?", options }];
  const withCopies = (canMake: boolean) => ({
    ...given,
    copies: {
      ...given.copies,
      canMake: () => Promise.resolve(canMake),
      sizeOf: () => Promise.resolve(undefined),
    },
  });
  const blind = blindRound({ questions });
  await assert.rejects(planOf(blind, withCopies(false)), /needs ImageMagick 7.+Install it/);
  await assert.rejects(planOf(blind, withCopies(true)), /gray\.png cannot be copied/);

  const tone = join(folder, "tone.wav");
  writeFileSync(tone, "a sound");
  const sounds = options.map((one) => ({ ...one, shows: [{ name: "Call", file: tone }] }));
  const ofSounds = blindRound({ questions: [{ ...questions[0], options: sounds }] });
  await planOf(ofSounds, withCopies(false));
  await planOf(smallRound({ questions }), withCopies(false));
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

test("A crop of a film was left out without a word, so a label stayed in sight.", () => {
  const piece = { left: 0, top: 0, width: 0.5, height: 0.5 };
  const [water] = blindRound().questions;
  const mistakesOf = (played: string, more: object, ofRound: object = {}): string[] => {
    const options = water.options.map((option) => ({
      ...option,
      shows: [{ name: "Moving", file: `pictures/${played}`, ...more }],
    }));
    const round = blindRound({ questions: [{ ...water, options }], ...ofRound });
    return mistakesIn(round).filter((one) => one.includes("crop"));
  };
  for (const played of ["hop.mp4", "hop.webm", "croak.wav"]) {
    assert.deepEqual(mistakesOf(played, {}), [], played);
    assert.equal(
      mistakesOf(played, { crop: piece })[0],
      `pictures/${played} is not a picture, so its crop in option zebrafish of question water cuts nothing away: cut the file itself, and take the crop out.`,
    );
  }
  assert.deepEqual(mistakesOf("hop.mp4", {}, { crop: piece }), [
    "pictures/hop.mp4 is not a picture, so the crop of the round cuts nothing away from it: cut the film itself, and give the crop to each picture instead.",
  ]);
  assert.deepEqual(mistakesOf("croak.wav", {}, { crop: piece }), [], "a sound shows nothing");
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

test("A blind round opened with a page that names its option or its file.", () => {
  const page = join(folder, "low-tide.html");
  const mistakesWith = (content: string, more: object = { isBlind: true }): string[] => {
    writeFileSync(page, content);
    const [question] = roundOfPages().questions;
    const [harbor, other] = question.options;
    const shows = [{ name: "Page", file: page }];
    const options = [{ ...harbor, name: "Far Quay (new)", shows }, other];
    return mistakesIn(roundOfPages({ questions: [{ ...question, options }], ...more })).filter(
      (one) => one.includes("contains"),
    );
  };
  const told = (word: string): string =>
    `${page} contains “${word}”. In a blind round, that shows which option it is. Take it out of the page, or give the option or the file another name. The page is named in option harbor of question page.`;
  assert.deepEqual(mistakesWith("<title>FAR\n  quay (New)</title>"), [told("Far Quay (new)")]);
  assert.deepEqual(mistakesWith("<!-- Low-Tide, 2nd try -->"), [told("low-tide")]);
  assert.deepEqual(mistakesWith("<p class=low-tide>far quay (new)"), [
    told("low-tide"),
    told("Far Quay (new)"),
  ]);
  for (const innocent of ["<p>Far quay", "<p>low-tides, élow-tide, low-tide_2", "<p>harbor"]) {
    assert.deepEqual(mistakesWith(innocent), [], innocent);
  }
  assert.deepEqual(mistakesWith("low-tide", {}), [], "a round with names may name them");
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
