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
import test, { after, type TestContext } from "node:test";

import { run as countRankings } from "./count-rankings.ts";
import { call, withChromium } from "./fixtures/in-browser.ts";
import type { Captured } from "./generated/captured.ts";
import type { PictureRanking } from "./generated/picture-ranking.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import type { Answer } from "./rank-page/answer.ts";
import type { ChangedSet, Opening, Reveal } from "./rank-page/messages.ts";
import { word } from "./rank-page/words.ts";
import { run as rankPictures } from "./rank-pictures.ts";
import { openRankingTable } from "./ranking-table.ts";

const example = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../contract/${name}.example.json`), "utf8"));
const round: PictureRound = example("picture-round");
const ranking: PictureRanking = example("picture-ranking");

const home = mkdtempSync(join(tmpdir(), "rank-pictures-"));
after(() => rmSync(home, { recursive: true, force: true }));

function roundOf(name: string, makers: readonly string[], kind = "place"): PictureRound {
  const folder = join(home, "rounds", name);
  mkdirSync(folder, { recursive: true });
  const pictures = makers.map((maker) => {
    const file = join(folder, `${maker}.png`);
    writeFileSync(file, maker);
    return { ...round.pictures[0], maker, file } as PictureRound["pictures"][number];
  });
  return { ...round, name, brief: { ...round.brief, kind }, pictures };
}
const three = roundOf("three-1", ["ink", "chalk", "clay"]);
const makerIn = (path = ""): string => readFileSync(path, "utf8");

function openTable(name: string, rounds: readonly PictureRound[] = [three]) {
  const rankings = join(home, name);
  const table = openRankingTable({ rounds, rankings, by: "test" });
  const { visit, sets } = table.visit();
  let turn = 0;
  const idOf = (maker: string, set: number): string =>
    sets[set]?.pictures.find(({ id }) => makerIn(table.pictureOf(id)) === maker)?.id ?? "";
  const answerWith = (makers: string[], ending: Answer["ending"] = null): Answer => ({
    presses: makers.map((maker) => ({
      picture: idOf(maker, 0),
      favorite: maker === "chalk",
    })),
    ending,
  });
  const save = (answer: Answer, set = 0): void => {
    turn += 1;
    table.save({ visit, turn, changed: [{ set, answer, at: turn }] });
  };
  const read = (round = "three-1"): PictureRanking =>
    JSON.parse(readFileSync(join(rankings, `${round}.test.json`), "utf8"));
  return { table, visit, sets, rankings, answerWith, save, read };
}

test("the page cannot tell who made a picture, and the order changes", () => {
  const firsts = Array.from({ length: 60 }, () => {
    const { table, sets } = openTable("hidden");
    assert.doesNotMatch(JSON.stringify(sets), /ink|chalk|clay|place|width|height/);
    assert.throws(() => table.reveal(), /when every set is answered/);
    return makerIn(table.pictureOf(sets[0]?.pictures[0]?.id ?? ""));
  });
  assert.equal(new Set(firsts).size, 3);
});

test("a round with more pictures than number keys is refused before anybody ranks it", () => {
  const makers = Array.from({ length: 10 }, (_none, index) => `maker-${index}`);
  assert.throws(
    () => openTable("ten", [roundOf("ten-1", makers)]),
    /^Error: ten-1 has 10 pictures/,
  );
  assert.equal(openTable("nine", [roundOf("nine-1", makers.slice(1))]).sets[0]?.pictures.length, 9);
});

test("every key is on disk at once, and undoing all of them leaves no file", () => {
  const { answerWith, save, read, rankings } = openTable("saved");
  save(answerWith(["chalk"]));
  assert.deepEqual([read().state, read().ranked.length], ["begun", 1]);
  save(answerWith(["chalk", "clay"]));
  const { state, kind, ranked, refused } = read();
  assert.deepEqual([state, kind, refused], ["done", "place", []]);
  assert.deepEqual(
    ranked.map(({ maker, favorite }) => [maker, favorite]),
    [
      ["chalk", true],
      ["clay", false],
      ["ink", false],
    ],
  );
  assert.equal(makerIn(resolve(rankings, ranked[0]?.file ?? "")), "chalk");
  save(answerWith(["chalk"], "none-left"));
  assert.deepEqual(
    read()
      .refused.map(({ maker }) => maker)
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
  const open = (rounds: PictureRound[]) =>
    openRankingTable({ rounds, rankings: join(home, "refused"), by: "test" });
  const lost = { ...three, name: "lost-1", pictures: round.pictures };
  assert.throws(() => open([three, three]), /share one file/);
  assert.throws(() => open([lost]), /There is no picture/);
  assert.throws(() => open([{ ...three, pictures: [] }]), /None of these rounds/);
  mkdirSync(join(home, "refused"));
  writeFileSync(join(home, "refused/three-1.test.json"), '{"format": "picture-pick"}');
  assert.throws(() => open([three]), /is no picture-ranking\/2/);
});

test("the page shows the same count of makers as the program gives at the end", () => {
  const { table, visit, sets } = openTable("counted", [three, roundOf("two-1", ["ink", "clay"])]);
  const changed = sets.map(({ pictures }, set) => ({
    set,
    answer: { presses: [{ picture: pictures[0]?.id ?? "", favorite: true }], ending: "none-left" },
    at: set + 1,
  })) satisfies ChangedSet[];
  table.save({ visit, turn: 1, changed });
  const { makers } = table.reveal();
  assert.deepEqual(makers, table.tally().makers);
  assert.equal(
    makers.reduce((sum, { favorites }) => sum + favorites, 0),
    2,
  );
  assert.equal(
    makers.reduce((sum, { shown }) => sum + shown, 0),
    5,
  );
});

async function openPage(context: TestContext, rounds: readonly PictureRound[], rankings: string) {
  const said = Promise.withResolvers<string>();
  context.mock.method(console, "error", (words: string) => said.resolve(words));
  const ending = rankPictures({ rounds, rankings, by: "test", port: 0 });
  const address = /http:\S+/.exec(await Promise.race([said.promise, ending.then(String)]))?.[0];
  assert.ok(address);
  const post = (path: string, body: unknown): Promise<Response> =>
    fetch(new URL(path, address), {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(address).origin },
      body: JSON.stringify(body),
    });
  context.after(() => post("finish", {}).catch(() => undefined));
  return { address, ending, post };
}

test("the page is served, saves, shows the makers at the end and ends with the count", async (context) => {
  const pair = roundOf("pair-1", ["ink", "chalk"], "still life");
  const { address, ending, post } = await openPage(context, [three, pair], join(home, "served"));
  const get = (path: string) => fetch(new URL(path, address));
  assert.match(await (await get("")).text(), /rank\.ts/);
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
  assert.equal(shown[1]?.pictures[0]?.maker, winner);
  assert.equal((await post("finish", {})).status, 200);
  const { kinds, makers } = await ending;
  assert.deepEqual(
    kinds.map(({ kind, favorites, refused }) => [kind, favorites, refused]),
    [
      ["still life", 1, 0],
      ["place", 0, 3],
    ],
  );
  assert.deepEqual([makers[0]?.maker, makers[0]?.places], [winner, [1]]);
});

test(
  "a person ranks with the keys, sees who made what, and finishes",
  withChromium,
  async (context) => {
    const colors = ["teal", "peru", "plum"];
    const drawn = (name: string, count: number): PictureRound => {
      const made = roundOf(
        name,
        colors.slice(0, count).map((color) => `by-${color}`),
      );
      for (const [index, { file }] of made.pictures.entries()) {
        const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${colors[index]}"/></svg>`;
        writeFileSync(file, drawing);
      }
      return made;
    };
    const rounds = [drawn("lantern-1", 3), drawn("lantern-2", 2), drawn("lantern-3", 1)];
    const rankings = join(home, "by-hand");
    const { address, ending } = await openPage(context, rounds, rankings);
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
    const { rankings: counted, makers } = await ending;
    assert.equal(counted, 3);
    assert.equal(
      makers.reduce((sum, { shown }) => sum + shown, 0),
      6,
    );
    const read = (name: string): PictureRanking =>
      JSON.parse(readFileSync(join(rankings, `${name}.test.json`), "utf8"));
    assert.deepEqual(
      read("lantern-1").ranked.map(({ favorite }) => favorite),
      [false, true, false],
    );
    assert.equal(read("lantern-2").refused.length, 2);
    assert.equal(read("lantern-3").ranked.length, 1);
  },
);

test("Two pictures by one maker were taken for one.", () => {
  const twice = roundOf("twice-1", ["ink", "chalk"]);
  const pictures = twice.pictures.map((picture) => ({ ...picture, maker: "ink" }));
  const { table, sets, visit, rankings } = openTable("own", [{ ...twice, pictures }]);
  const [first = "", second = ""] = sets[0]?.pictures.map(({ id }) => id) ?? [];
  const answer: Answer = { presses: [{ picture: second, favorite: false }], ending: null };
  table.save({ visit, turn: 1, changed: [{ set: 0, answer, at: 1 }] });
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

test("rankings add up over time, for one person, and only when they are done", () => {
  const wood: PictureRanking = {
    ...ranking,
    kind: "wood",
    ranked: ranking.ranked.toReversed(),
    refused: [],
  };
  const alone: PictureRanking = { ...ranking, ranked: ranking.ranked.slice(1), refused: [] };
  const { rankings, kinds, makers } = countRankings({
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
    makers.map(({ maker, shown, alone, places, refused, favorites }) => [
      maker,
      shown,
      alone,
      places,
      refused,
      favorites,
    ]),
    [
      ["chalk", 2, 0, [1, 1], 0, 2],
      ["ink", 3, 1, [1, 1], 0, 0],
      ["wax", 1, 0, [], 1, 0],
    ],
  );
  assert.deepEqual(
    kinds.map(({ kind, rankings, shown, refused }) => [kind, rankings, shown, refused]),
    [
      ["wood", 1, 2, 0],
      ["place", 2, 4, 1],
    ],
  );
});

test("A maker asked three times at once overtook the others by winning against itself.", () => {
  const own = (maker: string) => ({ maker, file: `${maker}.png` });
  const byInk = [own("ink"), own("ink")].map((one) => ({ ...one, favorite: false }));
  const { makers } = countRankings({
    rankings: [
      { ...ranking, ranked: byInk, refused: [own("ink")] },
      { ...ranking, ranked: byInk.slice(1), refused: [own("chalk")] },
      { ...ranking, ranked: [{ ...own("chalk"), favorite: false }, ...byInk], refused: [] },
    ],
    by: "test",
  });
  assert.deepEqual(
    makers.map(({ maker, shown, alone, places, refused }) => [
      maker,
      shown,
      alone,
      places,
      refused,
    ]),
    [
      ["ink", 6, 2, [1, 1, 1], 1],
      ["chalk", 2, 0, [1], 1],
    ],
  );
});
