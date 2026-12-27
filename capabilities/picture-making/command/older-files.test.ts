import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";

import { run as countRankings } from "./count-rankings.ts";
import type { PictureRankingOne } from "./generated/picture-ranking-1.ts";
import type { PictureRoundOne } from "./generated/picture-round-1.ts";
import { rankingOfToday, roundOfToday } from "./older-files.ts";
import { openRankingTable } from "./ranking-table.ts";

const contract = join(import.meta.dirname, "../contract");
const example = (name: string) =>
  JSON.parse(readFileSync(join(contract, `${name}.example.json`), "utf8"));
const oldRound: PictureRoundOne = example("picture-round-1");
const oldRanking: PictureRankingOne = example("picture-ranking-1");

const { $defs: parts } = JSON.parse(
  readFileSync(join(contract, "picture-round-1.schema.json"), "utf8"),
);
const [spelling = ""] = Object.keys(parts.picture.patternProperties);
const inBritishSpelling = spelling.replace("[^s]", "c").replaceAll(/[$^]/g, "");

const home = mkdtempSync(join(tmpdir(), "older-pictures-"));
after(() => rmSync(home, { recursive: true, force: true }));

test("a round of the first version becomes the same round as one of today", () => {
  assert.deepEqual(roundOfToday(oldRound), example("picture-round"));
  assert.deepEqual(roundOfToday(example("picture-round")), example("picture-round"));
  const [picture] = oldRound.pictures;
  assert.ok(picture);
  const { licenseNotes: notes, ...bare } = picture;
  const mark = "0".repeat(64);
  const more = roundOfToday({
    ...oldRound,
    scene: { kind: "place", words: "Brass trees." },
    combines: "brass-orchard-0",
    sent: "Join these.",
    references: [{ file: "sketch.png", sha256: mark }],
    pictures: [{ ...bare, [inBritishSpelling]: notes, source: "ink.svg" }, bare],
  });
  assert.deepEqual(more.references, ["sketch.png"]);
  assert.deepEqual(more.combines, { round: "brass-orchard-0", words: "Join these." });
  assert.deepEqual(
    more.pictures.map(({ terms, source }) => [terms, source]),
    [
      ["Example", "ink.svg"],
      ["Not written down", undefined],
    ],
  );
});

test("older and newer rankings are counted together", () => {
  const newer = example("picture-ranking");
  assert.deepEqual(rankingOfToday(oldRanking), newer);
  const by = oldRanking.by;
  assert.deepEqual(countRankings({ rankings: [oldRanking], by }), example("picture-tally"));
  const { rankings, kinds } = countRankings({ rankings: [oldRanking, newer], by });
  assert.deepEqual([rankings, kinds.map(({ kind }) => kind)], [2, ["place"]]);
});

test("A person who had begun to rank an older round had to begin again.", () => {
  const rankings = join(home, "rankings");
  const pictures = oldRound.pictures.map((picture) => ({
    ...picture,
    file: resolve(home, picture.file),
  }));
  mkdirSync(rankings, { recursive: true });
  for (const { file } of pictures) {
    writeFileSync(file, "a picture");
  }
  const [first] = pictures;
  assert.ok(first);
  const { maker } = first;
  const begun = {
    ...oldRanking,
    state: "begun",
    ranked: [{ maker, file: join("..", `${maker}.png`), favorite: true }],
    refused: [],
  };
  const file = join(rankings, `${oldRound.name}.test.json`);
  writeFileSync(file, JSON.stringify(begun));
  const table = openRankingTable({
    rounds: [
      { ...roundOfToday(oldRound), pictures: roundOfToday({ ...oldRound, pictures }).pictures },
    ],
    rankings,
    by: "test",
  });
  const [set] = table.visit().sets;
  assert.deepEqual(
    set?.answer.presses.map(({ picture, favorite }) => [table.pictureOf(picture), favorite]),
    [[first.file, true]],
  );
  assert.equal(JSON.parse(readFileSync(file, "utf8")).version, 1, "looking changes nothing");
});
