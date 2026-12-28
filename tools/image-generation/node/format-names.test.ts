import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import { openFormats } from "@melodic-software/command-runner/schema-validation.ts";

import { openRound } from "./candidates/round-file.ts";
import { rankingOfToday, roundOfToday } from "./candidates/upgrade-formats.ts";
import { openRankingFiles } from "./ranking/ranking-files.ts";
import { openPickFiles } from "./review/pick-files.ts";

/** Old name, name of today, version, and the example that holds such a document. */
const renamed = [
  ["picture-brief", "image-brief", 1, "image-brief"],
  ["picture-record", "image-pick-tally", 1, "image-pick-tally"],
  ["picture-pick", "image-pick", 1, "image-pick"],
  ["picture-tally", "image-ranking-tally", 2, "image-ranking-tally"],
  ["picture-ranking", "image-ranking", 2, "image-ranking"],
  ["picture-ranking", "image-ranking", 1, "image-ranking-v1"],
  ["picture-round", "image-round", 2, "image-round"],
  ["picture-round", "image-round", 1, "image-round-v1"],
  ["view-try", "multi-view-attempt", 1, "multi-view-attempt"],
  ["view-tries", "multi-view-attempts", 1, "multi-view-attempts"],
  ["views-brief", "multi-view-brief", 1, "multi-view-brief"],
  ["chosen-views", "multi-view-selection", 1, "multi-view-selection"],
] as const;

let repository = import.meta.dirname;
while (!existsSync(join(repository, "package-lock.json"))) {
  repository = dirname(repository);
}
const formats = await openFormats(repository, { checksEach: false });
const home = mkdtempSync(join(tmpdir(), "format-names-"));
after(() => rmSync(home, { recursive: true, force: true }));

const textOf = (example: string): string =>
  readFileSync(join(import.meta.dirname, `../schemas/examples/${example}.example.json`), "utf8");

/** The text as it was written before the rename, with the documents inside it. */
const asWrittenBefore = (text: string): string =>
  renamed.reduce((older, [old, today]) => older.replaceAll(`"${today}"`, `"${old}"`), text);

function saved(name: string, text: string): string {
  const file = join(home, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

for (const [old, today, version, example] of renamed) {
  test(`${old}/${version} loads as ${today}/${version}`, () => {
    const newer = saved(`${example}.json`, textOf(example));
    const older = saved(`${example}.old.json`, asWrittenBefore(textOf(example)));
    assert.equal(JSON.parse(readFileSync(older, "utf8")).format, old);
    const opened = formats.open(older, `${today}/${version}`);
    assert.equal(opened.format, today);
    assert.deepEqual(opened, formats.open(newer, `${today}/${version}`));
  });
}

test("a path held by an older file is found", () => {
  const newer = saved("pointed.json", textOf("image-pick"));
  const older = saved("pointed.old.json", asWrittenBefore(textOf("image-pick")));
  assert.equal(formats.pathAt(`${older}#/picked/0/file`), formats.pathAt(`${newer}#/picked/0/file`));
});

/** What the files of one round give back for a text, read from a folder of its own. */
function keptBy(open: typeof openPickFiles | typeof openRankingFiles, folder: string, text: string) {
  const { round, by } = JSON.parse(text);
  saved(join(folder, `${round}.${by}.json`), text);
  return open(join(home, folder), by).read(round);
}

test("saved picks and rankings of before are read again", () => {
  for (const [open, example] of [
    [openPickFiles, "image-pick"],
    [openRankingFiles, "image-ranking"],
    [openRankingFiles, "image-ranking-v1"],
  ] as const) {
    const older = keptBy(open, `${example}-older`, asWrittenBefore(textOf(example)));
    const newer = keptBy(open, `${example}-newer`, textOf(example));
    assert.ok(older);
    assert.deepEqual(
      JSON.parse(JSON.stringify(older).replaceAll("-older", "-newer")),
      JSON.parse(JSON.stringify(newer)),
    );
  }
});

test("a game that hands an older document to the library gets the names of today", () => {
  for (const example of ["image-round", "image-round-v1"]) {
    assert.deepEqual(
      roundOfToday(JSON.parse(asWrittenBefore(textOf(example)))),
      roundOfToday(JSON.parse(textOf(example))),
    );
  }
  for (const example of ["image-ranking", "image-ranking-v1"]) {
    assert.deepEqual(
      rankingOfToday(JSON.parse(asWrittenBefore(textOf(example)))),
      rankingOfToday(JSON.parse(textOf(example))),
    );
  }
  const folder = join(home, "handed");
  mkdirSync(folder);
  const facts = JSON.parse(asWrittenBefore(textOf("image-round")));
  const written = openRound(folder, { ...facts, pictures: [] }).now();
  assert.deepEqual([written.format, written.brief.format], ["image-round", "image-brief"]);
});
