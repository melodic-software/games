import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import test from "node:test";

import type { NamedRound, Opening, Verdict } from "../../browser/review/messages.ts";
import { word } from "../../browser/review/strings.ts";
import { coloredRound } from "../../node/fixtures/colored-rounds.ts";
import { openPage } from "../../node/fixtures/fake-page.ts";
import { call, withChromium } from "../../node/fixtures/in-browser.ts";
import { scratch } from "../../node/fixtures/only-programs.ts";
import type { Captured } from "../../node/generated/captured.ts";
import type { ImagePick } from "../../node/generated/image-pick.ts";
import type { ImageRound } from "../../node/generated/image-round.ts";
import { askForPicks } from "../../node/review/ask-for-picks.ts";
import { openPickingTable } from "../../node/review/pick-session.ts";

const pair = coloredRound("brass-orchard-1", { ink: "teal", chalk: "peru" });
const readPick = (folder: string, round: string): ImagePick =>
  JSON.parse(readFileSync(join(folder, `${round}.test.json`), "utf8"));
const openTable = (picks: string, rounds: readonly ImageRound[] = [pair]) =>
  openPickingTable({ rounds, picks: join(scratch, picks), by: "test" });
const generatorIn = (path = ""): string => basename(path, ".svg");

test("A picture was judged by who made it.", () => {
  assert.doesNotMatch(JSON.stringify(openTable("hidden").show()), /ink|chalk|clay|width|height/);
  const firsts = Array.from({ length: 60 }, () => {
    const table = openTable("hidden");
    assert.throws(() => table.reveal(), /when every round is judged/);
    return generatorIn(table.pictureOf(table.show()[0]?.pictures[0]?.mark ?? ""));
  });
  assert.equal(new Set(firsts).size, 2, "the order changes");
});

test("a page that is still open from before a restart saves the right pictures", () => {
  const before = openTable("restarted");
  const pictures = before.show()[0]?.pictures ?? [];
  const [first] = pictures;
  const judged = pictures.map(({ mark }) => ({
    mark,
    verdict: mark === first?.mark ? ("best" as const) : ("rejected" as const),
    note: "",
  }));
  const after = openTable("restarted");
  after.save(pair.name, { pictures: judged, remark: "" });
  const folder = join(scratch, "restarted");
  const file = readPick(folder, pair.name).picked[0]?.file ?? "";
  assert.equal(resolve(folder, file), before.pictureOf(first?.mark ?? ""));
});

test("Two pictures by one generator were taken for one.", () => {
  const twice = {
    ...pair,
    pictures: pair.pictures.map((picture) => ({ ...picture, generator: "ink" })),
  };
  const table = openTable("own", [twice]);
  const [best, other] = table.show()[0]?.pictures ?? [];
  const pictures = [
    { mark: best?.mark ?? "", verdict: "best" as const, note: "The light" },
    { mark: other?.mark ?? "", verdict: "rejected" as const, note: "The trees" },
  ];
  table.save(pair.name, { pictures, remark: "" });
  const again = openTable("own", [twice]);
  assert.deepEqual(
    new Map(again.show()[0]?.pictures.map(({ mark, verdict, note }) => [mark, [verdict, note]])),
    new Map(pictures.map(({ mark, verdict, note }) => [mark, [verdict, note]])),
  );
  assert.deepEqual(again.pickTally().rows, [
    {
      ...{ kind: "place", generator: "ink", shown: 2, picked: 1, best: 1 },
      ...{ kept: ["The light"], disliked: ["The trees"] },
    },
  ]);
});

test("a saved pick that belongs to other pictures is refused before the page opens", () => {
  const table = openTable("strange");
  const shown = table.show()[0]?.pictures;
  const judged = shown?.map(({ mark }, index) => ({
    ...{ mark, note: "" },
    verdict: index === 0 ? ("best" as const) : ("rejected" as const),
  }));
  table.save(pair.name, { pictures: judged ?? [], remark: "" });
  const other = coloredRound("paper-lantern-1", { wax: "plum" });
  assert.throws(() => openTable("strange", [{ ...other, name: pair.name }]), /not in that round/);
});

test("a saved pick of an older version is refused before the page opens, and left as it is", () => {
  const older = { format: "image-pick", version: 1, round: pair.name, picked: [] };
  const folder = join(scratch, "older");
  mkdirSync(folder);
  writeFileSync(join(folder, `${pair.name}.test.json`), JSON.stringify(older));
  assert.throws(() => openTable("older"), /is image-pick\/1, but image-pick\/2 is needed\. /);
  assert.deepEqual(readPick(folder, pair.name), older);
});

test("the page is served, saves only whole answers, and ends with the count", async (context) => {
  const picks = join(scratch, "served");
  const { get, post, ending } = await openPage(context, (port) =>
    askForPicks({ rounds: [pair], picks, by: "test", port }),
  );
  assert.match(await (await get("")).text(), /main\.ts/);
  assert.equal((await get("pictures/none")).status, 404);
  const { rounds, lenses }: Opening = await (await get("rounds")).json();
  assert.equal(lenses, undefined);
  const [first = "", second = ""] = rounds[0]?.pictures.map(({ mark }) => mark) ?? [];
  const judge = (one: Verdict | undefined, other: Verdict | undefined) =>
    post(`picks/${pair.name}`, {
      pictures: [
        { mark: first, verdict: one, note: "The light " },
        { mark: second, verdict: other, note: "Never again" },
      ],
      remark: "",
    });
  const early = await get("result");
  assert.deepEqual([early.status, await early.text()], [400, word("refusal.notAllPicked")]);
  assert.equal((await post("finish", {})).status, 400);
  for (const [one, other, why] of [
    ["best", undefined, "refusal.notAllJudged"],
    ["best", "best", "refusal.oneBest"],
    ["usable", "rejected", "refusal.oneBest"],
  ] as const) {
    const answer = await judge(one, other);
    assert.deepEqual([answer.status, await answer.text()], [400, word(why)]);
  }
  const strange = { pictures: [{ mark: "ink", verdict: "best", note: "" }], remark: "" };
  assert.equal((await post(`picks/${pair.name}`, strange)).status, 400);
  assert.equal(existsSync(picks), false);
  assert.equal((await judge("best", "rejected")).status, 200);
  const [named]: NamedRound[] = await (await get("result")).json();
  assert.deepEqual(named?.pictures.map(({ generator }) => generator).toSorted(), ["Chalk", "Ink"]);
  assert.equal((await post("finish", {})).status, 200);
  assert.deepEqual(
    (await ending).rows.map(({ shown, picked, best, kept, disliked }) => [
      ...[shown, picked, best],
      ...[kept, disliked],
    ]),
    [
      [1, 1, 1, ["The light"], []],
      [1, 0, 0, [], ["Never again"]],
    ],
  );
});

test(
  "a person judges with the keys, looks closer, sees who made what, and finishes",
  withChromium,
  async (context) => {
    const three = coloredRound("tin-kettle-1", { ink: "teal", chalk: "peru", wax: "plum" });
    const picks = join(scratch, "by-hand");
    const { address, ending } = await openPage(context, (port) =>
      askForPicks({
        ...{ rounds: [three, pair], picks, by: "test", port },
        lenses: { module: import.meta.resolve("../../node/fixtures/custom-lenses.ts") },
      }),
    );
    const steps = join(scratch, "pick-steps.json");
    const press = (...keys: string[]) => keys.map((key) => ({ press: key }));
    const drawn = { waitFor: ".pane img" };
    writeFileSync(
      steps,
      JSON.stringify({
        format: "page-steps",
        version: 1,
        steps: [
          ...[drawn, { waitFor: ".judge-letter:not([hidden])" }, { picture: "first" }],
          ...[...press("KeyW"), { type: "The wheel" }, ...press("Enter")],
          ...press("Digit1", "Enter", "Digit1", "Control+KeyZ", "Digit3", "Enter", "Digit2"),
          ...[...press("Enter"), { waitFor: ".decided" }, { picture: "decided" }],
          ...[...press("Enter", "KeyM", "Enter", "Enter"), { waitFor: "[data-matched]" }],
          ...[{ picture: "matched" }, ...press("Digit0", "KeyN"), { waitFor: ".decided" }],
          ...[...press("Enter"), { waitFor: ".names img" }, { picture: "names" }],
          ...[...press("Enter"), { waitFor: ".ending" }, { picture: "ending" }],
        ],
      }),
    );
    const given = { url: address, folder: join(scratch, "seen"), steps, size: "1600x900" };
    const { errors } = (await call("capture", given)) as Captured;
    assert.deepEqual(errors, []);
    const { rows } = await ending;
    assert.equal(
      rows.reduce((sum, { shown }) => sum + shown, 0),
      5,
    );
    const judged = readPick(picks, three.name);
    assert.deepEqual([judged.picked.length, judged.picked[0]?.keep], [2, "The wheel"]);
    assert.deepEqual(readPick(picks, pair.name).picked, []);
    assert.equal(readdirSync(picks).length, 2);
  },
);

test(
  "Verdicts that came back after a page was loaded again were never saved.",
  withChromium,
  async (context) => {
    const picks = join(scratch, "came-back");
    const { address, ending } = await openPage(context, (port) =>
      askForPicks({
        ...{ rounds: [pair], picks, by: "test", port },
        lenses: { module: import.meta.resolve("../../node/fixtures/saved-drafts.ts") },
      }),
    );
    const steps = join(scratch, "came-back.json");
    const wayOut = [{ press: "Enter" }, { waitFor: ".names img" }, { press: "Enter" }];
    writeFileSync(
      steps,
      JSON.stringify({
        format: "page-steps",
        version: 1,
        steps: [{ waitFor: ".decided" }, ...wayOut, { waitFor: ".ending" }],
      }),
    );
    const given = { url: address, folder: join(scratch, "came-back-seen"), steps, size: "900x600" };
    const { errors } = (await call("capture", given)) as Captured;
    assert.deepEqual(errors, []);
    await ending;
    assert.equal(readPick(picks, pair.name).picked.length, 1);
  },
);
