import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";

import type { Answer } from "../../browser/ranking/answer.ts";
import type { ChangedSet, Opening, Reveal } from "../../browser/ranking/messages.ts";
import { word } from "../../browser/ranking/strings.ts";
import { coloredRound } from "../../node/fixtures/colored-rounds.ts";
import { openPage } from "../../node/fixtures/fake-page.ts";
import { call, withChromium } from "../../node/fixtures/in-browser.ts";
import type { Captured } from "../../node/generated/captured.ts";
import type { ImageRanking } from "../../node/generated/image-ranking.ts";
import type { ImageRound } from "../../node/generated/image-round.ts";
import { openRankingTable } from "../../node/ranking/ranking-session.ts";
import { run as countRankings } from "./count-rankings.ts";
import { run as rankPictures } from "./rank-pictures.ts";

const example = (name: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, `../../schemas/examples/${name}.example.json`), "utf8"),
  );
const round: ImageRound = example("image-round");
const ranking: ImageRanking = example("image-ranking");

const home = mkdtempSync(join(tmpdir(), "rank-pictures-"));
after(() => rmSync(home, { recursive: true, force: true }));

function roundOf(name: string, generators: readonly string[], kind = "place"): ImageRound {
  const folder = join(home, "rounds", name);
  mkdirSync(folder, { recursive: true });
  const pictures = generators.map((generator) => {
    const file = join(folder, `${generator}.png`);
    writeFileSync(file, generator);
    return { ...round.pictures[0], generator, file } as ImageRound["pictures"][number];
  });
  return { ...round, name, brief: { ...round.brief, kind }, pictures };
}
const three = roundOf("three-1", ["ink", "chalk", "clay"]);
const readRanking = (folder: string, name: string): ImageRanking =>
  JSON.parse(readFileSync(join(folder, `${name}.test.json`), "utf8"));
const total = (generators: Reveal["generators"], key: "favorites" | "shown"): number =>
  generators.reduce((sum, generator) => sum + generator[key], 0);
const generatorIn = (path = ""): string => readFileSync(path, "utf8");

function openTable(name: string, rounds: readonly ImageRound[] = [three]) {
  const rankings = join(home, name);
  const table = openRankingTable({ rounds, rankings, by: "test" });
  const { visit, sets } = table.visit();
  let turn = 0;
  const idOf = (generator: string): string =>
    sets[0]?.pictures.find(({ id }) => generatorIn(table.pictureOf(id)) === generator)?.id ?? "";
  const answerWith = (generators: string[], ending: Answer["ending"] = null): Answer => ({
    presses: generators.map((generator) => ({
      picture: idOf(generator),
      favorite: generator === "chalk",
    })),
    ending,
  });
  const save = (answer: Answer): void => {
    turn += 1;
    table.save({ visit, turn, changed: [{ set: 0, answer, at: turn }] });
  };
  const read = (): ImageRanking => readRanking(rankings, "three-1");
  return { table, visit, sets, rankings, answerWith, save, read };
}

test("the page cannot tell who made a picture, and the order changes", () => {
  const firsts = Array.from({ length: 60 }, () => {
    const { table, sets } = openTable("hidden");
    assert.doesNotMatch(JSON.stringify(sets), /ink|chalk|clay|place|width|height/);
    assert.throws(() => table.reveal(), /when every set is answered/);
    return generatorIn(table.pictureOf(sets[0]?.pictures[0]?.id ?? ""));
  });
  assert.equal(new Set(firsts).size, 3);
});

test("a round with more pictures than number keys is refused before anybody ranks it", () => {
  const generators = Array.from({ length: 10 }, (_none, index) => `generator-${index}`);
  assert.throws(
    () => openTable("ten", [roundOf("ten-1", generators)]),
    /^Error: ten-1 has 10 pictures/,
  );
  assert.equal(
    openTable("nine", [roundOf("nine-1", generators.slice(1))]).sets[0]?.pictures.length,
    9,
  );
});

test("every key is on disk at once, and undoing all of them leaves no file", () => {
  const { answerWith, save, read, rankings } = openTable("saved");
  save(answerWith(["chalk"]));
  assert.deepEqual([read().state, read().ranked.length], ["begun", 1]);
  save(answerWith(["chalk", "clay"]));
  const { state, kind, ranked, rejected } = read();
  assert.deepEqual([state, kind, rejected], ["done", "place", []]);
  assert.deepEqual(
    ranked.map(({ generator, favorite }) => [generator, favorite]),
    [
      ["chalk", true],
      ["clay", false],
      ["ink", false],
    ],
  );
  assert.equal(generatorIn(resolve(rankings, ranked[0]?.file ?? "")), "chalk");
  save(answerWith(["chalk"], "none-left"));
  assert.deepEqual(
    read()
      .rejected.map(({ generator }) => generator)
      .toSorted((a, b) => a.localeCompare(b)),
    ["clay", "ink"],
  );
  save(answerWith([]));
  assert.deepEqual(readdirSync(rankings), []);
});

test("closing and opening again goes on at the same key, in a new order", () => {
  const first = openTable("again");
  first.save(first.answerWith(["clay"]));
  const second = openTable("again");
  const [set] = second.sets;
  assert.deepEqual(set?.answer, second.answerWith(["clay"]));
  assert.equal(set?.at, 1);
});

test("an old message or an old page never replaces a newer answer", () => {
  const { table, visit, answerWith, save, read } = openTable("late");
  save(answerWith(["ink"]));
  save(answerWith(["ink", "clay"]));
  table.save({ visit, turn: 1, changed: [{ set: 0, answer: answerWith([]), at: 1 }] });
  assert.equal(read().state, "done");
  table.visit();
  assert.throws(() => save(answerWith([])), /not the newest/);
  assert.equal(read().state, "done");
});

test("pictures that do not belong to a set are refused", () => {
  const { answerWith, save, rankings } = openTable("foreign");
  const [press] = answerWith(["ink"]).presses;
  assert.ok(press);
  assert.throws(() => save({ presses: [press, press], ending: null }), /do not belong/);
  assert.throws(
    () => save({ presses: [{ picture: "ink", favorite: false }], ending: null }),
    /do not belong/,
  );
  assert.equal(existsSync(rankings), false);
});

test("rounds that would lose something are refused before the page opens", () => {
  const open = (rounds: ImageRound[]) =>
    openRankingTable({ rounds, rankings: join(home, "refused"), by: "test" });
  const lost = { ...three, name: "lost-1", pictures: round.pictures };
  assert.throws(() => open([three, three]), /share one file/);
  assert.throws(() => open([lost]), /There is no picture/);
  assert.throws(() => open([{ ...three, pictures: [] }]), /None of these rounds/);
  mkdirSync(join(home, "refused"));
  writeFileSync(join(home, "refused/three-1.test.json"), '{"format": "image-pick"}');
  assert.throws(() => open([three]), /is no image-ranking\. /);
  const older = { format: "image-ranking", version: 2, round: "three-1", ranked: [], refused: [] };
  writeFileSync(join(home, "refused/three-1.test.json"), JSON.stringify(older));
  assert.throws(() => open([three]), /is image-ranking\/2, but image-ranking\/3 is needed\. /);
  assert.deepEqual(readRanking(join(home, "refused"), "three-1"), older);
});

test("the page shows the same count of generators as the program gives at the end", () => {
  const { table, visit, sets } = openTable("counted", [three, roundOf("two-1", ["ink", "clay"])]);
  const changed = sets.map(({ pictures }, set) => ({
    set,
    answer: { presses: [{ picture: pictures[0]?.id ?? "", favorite: true }], ending: "none-left" },
    at: set + 1,
  })) satisfies ChangedSet[];
  table.save({ visit, turn: 1, changed });
  const { generators } = table.reveal();
  assert.deepEqual(generators, table.tally().generators);
  assert.equal(total(generators, "favorites"), 2);
  assert.equal(total(generators, "shown"), 5);
});

test("the page is served, saves, shows the generators at the end and ends with the count", async (context) => {
  const pair = roundOf("pair-1", ["ink", "chalk"], "still life");
  const { get, ending, post } = await openPage(context, (port) =>
    rankPictures({ rounds: [three, pair], rankings: join(home, "served"), by: "test", port }),
  );
  assert.match(await (await get("")).text(), /main\.ts/);
  assert.equal((await get("..%2Frank-pictures.ts")).status, 404);
  assert.equal((await get("visits")).status, 404, "a link on another site opens no visit");
  const { visit, sets }: Opening = await (await post("visits", {})).json();
  const [first = "", second = ""] = sets[1]?.pictures.map(({ id }) => id) ?? [];
  const winner = await (await get(`pictures/${first}`)).text();
  const changed = [
    { set: 0, answer: { presses: [], ending: "none-left" }, at: 1 },
    { set: 1, answer: { presses: [{ picture: first, favorite: true }], ending: null }, at: 2 },
  ];
  const early = await get("result");
  assert.deepEqual([early.status, await early.text()], [400, word("refusal.notAnswered")]);
  const older = await post("rankings", { visit: "older", turn: 1, changed });
  assert.deepEqual([older.status, await older.text()], [400, word("refusal.olderPage")]);
  assert.equal((await post("rankings", { visit, turn: 1, changed })).status, 200);
  const { sets: shown }: Reveal = await (await get("result")).json();
  assert.deepEqual(
    shown[1]?.pictures.map(({ id, place }) => [id, place]),
    [
      [first, 1],
      [second, 2],
    ],
  );
  assert.equal(shown[1]?.pictures[0]?.generator, winner);
  assert.equal((await post("finish", {})).status, 200);
  const { kinds, generators } = await ending;
  assert.deepEqual(
    kinds.map(({ kind, favorites, rejected }) => [kind, favorites, rejected]),
    [
      ["still life", 1, 0],
      ["place", 0, 3],
    ],
  );
  assert.deepEqual([generators[0]?.generator, generators[0]?.places], [winner, [1]]);
});

test(
  "a person ranks with the keys, sees who made what, and finishes",
  withChromium,
  async (context) => {
    const colors = { "by-teal": "teal", "by-peru": "peru" };
    const rounds = [
      coloredRound("lantern-1", { ...colors, "by-plum": "plum" }),
      coloredRound("lantern-2", colors),
      coloredRound("lantern-3", { "by-teal": "teal" }),
    ];
    const rankings = join(home, "by-hand");
    const { address, ending } = await openPage(context, (port) =>
      rankPictures({ rounds, rankings, by: "test", port }),
    );
    const steps = join(home, "steps.json");
    const press = (...keys: string[]) => keys.map((key) => ({ press: key }));
    writeFileSync(
      steps,
      JSON.stringify({
        format: "page-steps",
        version: 1,
        steps: [
          ...[{ waitFor: ".layer:not([inert]) .picture" }, ...press("Digit2", "KeyL", "Digit1")],
          ...[{ waitFor: ".settling, .winner[data-state=won]" }, { wait: 700 }],
          ...[...press("Digit1", "Backspace", "KeyX"), { wait: 700 }],
          ...[...press("Space"), { waitFor: ".result h1" }],
          ...[...press("KeyS"), { waitFor: ".question" }, ...press("Digit1")],
          ...[{ waitFor: ".result h1" }, ...press("Enter"), { waitFor: ".message .winner" }],
        ],
      }),
    );
    const given = { url: address, folder: join(home, "seen"), steps, size: "1280x720" };
    const { errors } = (await call("capture", given)) as Captured;
    assert.deepEqual(errors, []);
    const { rankings: counted, generators } = await ending;
    assert.equal(counted, 3);
    assert.equal(total(generators, "shown"), 6);
    assert.deepEqual(
      readRanking(rankings, "lantern-1").ranked.map(({ favorite }) => favorite),
      [false, true, false],
    );
    assert.equal(readRanking(rankings, "lantern-2").rejected.length, 2);
    assert.equal(readRanking(rankings, "lantern-3").ranked.length, 1);
  },
);

test("Two pictures by one generator were taken for one.", () => {
  const twice = roundOf("twice-1", ["ink", "chalk"]);
  const pictures = twice.pictures.map((picture) => ({ ...picture, generator: "ink" }));
  const { table, sets, save, rankings } = openTable("own", [{ ...twice, pictures }]);
  const [first = "", second = ""] = sets[0]?.pictures.map(({ id }) => id) ?? [];
  const answer: Answer = { presses: [{ picture: second, favorite: false }], ending: null };
  save(answer);
  assert.deepEqual(
    table.reveal().sets[0]?.pictures.map(({ id, place }) => [id, place]),
    [
      [second, 1],
      [first, 2],
    ],
  );
  const again = openTable("own", [{ ...twice, pictures }]);
  const [press] = again.sets[0]?.answer.presses ?? [];
  assert.equal(
    again.table.pictureOf(press?.picture ?? ""),
    table.pictureOf(second),
    `the same picture as in ${rankings}`,
  );
});

test("the count of a ranking is the example of its format", () => {
  assert.deepEqual(
    countRankings({ rankings: [ranking], by: ranking.by }),
    example("image-ranking-tally"),
  );
});

test("rankings add up over time, for one person, and only when they are done", () => {
  const wood: ImageRanking = {
    ...ranking,
    kind: "wood",
    ranked: ranking.ranked.toReversed(),
    rejected: [],
  };
  const alone: ImageRanking = { ...ranking, ranked: ranking.ranked.slice(1), rejected: [] };
  const { rankings, kinds, generators } = countRankings({
    rankings: [
      ranking,
      wood,
      alone,
      { ...ranking, by: "friend" },
      { ...ranking, state: "skipped" },
      { ...ranking, state: "begun" },
    ],
    by: "test",
  });
  assert.equal(rankings, 3);
  assert.deepEqual(
    generators.map(({ generator, shown, alone, places, rejected, favorites }) => [
      generator,
      shown,
      alone,
      places,
      rejected,
      favorites,
    ]),
    [
      ["chalk", 2, 0, [1, 1], 0, 2],
      ["ink", 3, 1, [1, 1], 0, 0],
      ["wax", 1, 0, [], 1, 0],
    ],
  );
  assert.deepEqual(
    kinds.map(({ kind, rankings, shown, rejected }) => [kind, rankings, shown, rejected]),
    [
      ["wood", 1, 2, 0],
      ["place", 2, 4, 1],
    ],
  );
});

test("A generator asked three times at once overtook the others by winning against itself.", () => {
  const own = (generator: string) => ({ generator, file: `${generator}.png` });
  const byInk = [own("ink"), own("ink")].map((one) => ({ ...one, favorite: false }));
  const { generators } = countRankings({
    rankings: [
      { ...ranking, ranked: byInk, rejected: [own("ink")] },
      { ...ranking, ranked: byInk.slice(1), rejected: [own("chalk")] },
      { ...ranking, ranked: [{ ...own("chalk"), favorite: false }, ...byInk], rejected: [] },
    ],
    by: "test",
  });
  assert.deepEqual(
    generators.map(({ generator, shown, alone, places, rejected }) => [
      generator,
      shown,
      alone,
      places,
      rejected,
    ]),
    [
      ["ink", 6, 2, [1, 1, 1], 1],
      ["chalk", 2, 0, [1], 1],
    ],
  );
});
