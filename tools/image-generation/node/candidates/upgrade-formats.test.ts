import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";

import { run as countRankings } from "../../commands/ranking/count-rankings.ts";
import { run as countPicks } from "../../commands/review/count-picks.ts";
import type { ImageRankingOne } from "../generated/image-ranking-v1.ts";
import type { ImageRoundOne } from "../generated/image-round-v1.ts";
import { openRankingTable } from "../ranking/ranking-session.ts";
import { pickOfToday, rankingOfToday, roundOfToday } from "./upgrade-formats.ts";

const contract = join(import.meta.dirname, "../../schemas");
const example = (name: string) =>
  JSON.parse(readFileSync(join(contract, "examples", `${name}.example.json`), "utf8"));
const oldRound: ImageRoundOne = example("image-round-v1");
const oldRanking: ImageRankingOne = example("image-ranking-v1");

const { $defs: parts } = JSON.parse(
  readFileSync(join(contract, "image-round-v1.schema.json"), "utf8"),
);
const [spelling = ""] = Object.keys(parts.picture.patternProperties);
const inBritishSpelling = spelling.replace("[^s]", "c").replaceAll(/[$^]/g, "");

const home = mkdtempSync(join(tmpdir(), "older-pictures-"));
after(() => rmSync(home, { recursive: true, force: true }));

test("a round of any version becomes the same round as one of today", () => {
  assert.deepEqual(roundOfToday(oldRound), example("image-round"));
  assert.deepEqual(roundOfToday(example("image-round-v2")), example("image-round"));
  assert.deepEqual(roundOfToday(example("image-round")), example("image-round"));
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
  const newer = example("image-ranking");
  assert.deepEqual(rankingOfToday(oldRanking), newer);
  assert.deepEqual(rankingOfToday(example("image-ranking-v2")), newer);
  const by = oldRanking.by;
  assert.deepEqual(countRankings({ rankings: [oldRanking], by }), example("image-ranking-tally"));
  const { rankings, kinds } = countRankings({ rankings: [oldRanking, newer], by });
  assert.deepEqual([rankings, kinds.map(({ kind }) => kind)], [2, ["place"]]);
});

test("a pick of before is counted like one of today", () => {
  const [older, newer] = [example("image-pick-v1"), example("image-pick")];
  assert.deepEqual(pickOfToday(older), newer);
  const { by } = newer;
  assert.deepEqual(countPicks({ picks: [older], by }), countPicks({ picks: [newer], by }));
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
