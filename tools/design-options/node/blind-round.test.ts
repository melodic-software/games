import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { Ajv2020 } from "ajv/dist/2020.js";

import { answerTo } from "../core/answer.ts";
import type { BlindOpening, LetterPreference } from "../core/blind-round.ts";
import type { DesignAnswer } from "../core/generated/design-answer.ts";
import { openBlind, post, sendBlind } from "./fixtures/fake-page.ts";
import { blindRound, hiddenWords, manyOptions, smallRound } from "./fixtures/small-round.ts";
import { openPracticeRound } from "./fixtures/temporary-round.ts";

const tie: LetterPreference = { says: "no-difference" };
const prefer = (letter: string): LetterPreference => ({ says: "prefers", letter });
const schema = JSON.parse(
  readFileSync(join(import.meta.dirname, "../schemas/design-answer.schema.json"), "utf8"),
);

function pageOf(home: string, { visit, answer }: BlindOpening) {
  const knows = [answer.changedAt];
  let now = answer;
  return async (different: object, ...preferences: readonly (LetterPreference | null)[]) => {
    const replies = now.replies.map((one, index) => ({
      ...one,
      preference: preferences[index] ?? one.preference,
    }));
    const next = { ...now, replies, ...different, changedAt: now.changedAt + 1 };
    const response = await sendBlind(home, { visit, knows, answer: next });
    if (response.ok) {
      now = next;
      knows.push(next.changedAt);
    }
    return { status: response.status, text: await response.text() };
  };
}
const orderIn = (answer: DesignAnswer | undefined): string =>
  (answer?.comparisons ?? [])
    .flatMap(({ options }) => options.map(({ id, letter }) => `${letter} ${id}`))
    .join();
const addressesIn = ({ plan }: BlindOpening): string[] =>
  plan.questions.flatMap(({ options }) =>
    options.flatMap(({ shows }) => shows.map(({ address }) => address)),
  );
const filesShown = (home: string, opening: BlindOpening): Promise<string[]> =>
  Promise.all(
    addressesIn(opening).map(async (address) => {
      const response = await fetch(new URL(address, home));
      return Buffer.from(await response.arrayBuffer()).toString("base64");
    }),
  );

test("The page, a picture or an error said before the end which option is which.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const got: string[] = [];
  const read = async (asked: Promise<Response>): Promise<string> => {
    const response = await asked;
    const headers = JSON.stringify([...response.headers]);
    const text = Buffer.from(await response.arrayBuffer()).toString("latin1");
    got.push(`${headers} ${text}`);
    return text;
  };
  const opening: BlindOpening = JSON.parse(await read(post(`${home}opening`, {})));
  const addresses = addressesIn(opening);
  assert.equal(addresses.length, 4);
  assert.ok(!got[0]?.includes('"isLive":true'), "one option is not marked as the real game");
  const others = ["", "main.ts", "game", "shows/", "shows/0", "shows/1/0", "shows/thundercloud"];
  for (const address of [...addresses, `${addresses[0]}?width=1&close`, ...others]) {
    await read(fetch(new URL(address, home)));
  }
  const say = pageOf(home, opening);
  for (const { text } of [
    await say({}, prefer("B")),
    await say({}, prefer("Z")),
    await say({ isFinished: true }),
    await say({ words: 7 }),
  ]) {
    got.push(text);
  }
  assert.ok(!got.some((text) => text.includes(round.folder)), "no answer names a folder");
  got.push(JSON.stringify(round.events()));
  const leaks = (texts: readonly string[]): string[] =>
    hiddenWords.filter((word) => texts.some((text) => text.includes(word)));
  assert.deepEqual(leaks(got), []);

  const { text } = await say({ isFinished: true }, prefer("B"), tie);
  assert.ok(leaks([text]).includes("Quokka"), "the same search finds a name after the end");
});

test("The address of a picture followed the round file and not the draw.", async () => {
  const round = openPracticeRound(manyOptions());
  const home = await round.start();
  const shown = await filesShown(home, await openBlind(home));
  const [comparison] = round.answer()?.comparisons ?? [];
  const drawn = comparison?.options.map(({ id }) =>
    readFileSync(join(round.folder, `pictures/${id}.png`), "base64"),
  );
  assert.equal(new Set(shown).size, 9);
  assert.deepEqual(shown, drawn);
});

test("A reload or a restart changed what A is, or two rounds had the same order.", async () => {
  const rounds = [1, 2, 3].map((number) =>
    openPracticeRound(manyOptions({ id: `blind-${number}` })),
  );
  const orders = await Promise.all(
    rounds.map(async (round) => {
      const home = await round.start();
      const before = await filesShown(home, await openBlind(home));
      const order = orderIn(round.answer());
      assert.deepEqual(await filesShown(home, await openBlind(home)), before, "after a reload");
      await round.stop();
      const again = await round.start();
      assert.deepEqual(await filesShown(again, await openBlind(again)), before, "after a restart");
      assert.equal(orderIn(round.answer()), order);
      return order;
    }),
  );
  assert.equal(new Set(orders).size, 3);
});

test("Practice kept its order, or a new opening changed the pictures of an older window.", async () => {
  const round = openPracticeRound(manyOptions());
  const home = await round.start("--practice");
  const first = await openBlind(home);
  const before = await filesShown(home, first);
  const second = await openBlind(home);
  assert.notDeepEqual(await filesShown(home, second), before);
  assert.deepEqual(await filesShown(home, first), before);
  assert.equal(round.answer(), undefined);
});

test("A choice that came after the names were seen was taken.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  const early = await say({ isFinished: true }, prefer("A"));
  assert.deepEqual([early.status, /Not every question/.test(early.text)], [403, true]);
  assert.equal((await say({ isFinished: true }, prefer("A"), tie)).status, 200);
  const kept = round.answer();
  for (const late of [
    await say({}, prefer("B")),
    await say({}, prefer("A"), prefer("A")),
    await say({ isFinished: false }),
  ]) {
    assert.deepEqual([late.status, /choices are fixed/.test(late.text)], [403, true]);
  }
  assert.deepEqual(round.answer(), kept);

  assert.equal((await say({ words: "Said later." })).status, 200);
  assert.equal(round.answer()?.words, "Said later.");
  const { reveal, answer } = await openBlind(home);
  assert.equal(answer.isFinished, true);
  assert.deepEqual(reveal?.["frog"]?.map(({ name }) => name).toSorted(), ["Narwhal", "Platypus"]);
});

test("An option with the id no-difference was taken for a tie.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  const [water] = round.answer()?.comparisons ?? [];
  const letter = water?.options.find(({ id }) => id === "no-difference")?.letter ?? "";
  await say({ isFinished: true }, prefer(letter), tie);
  const isAnswer = new Ajv2020({ strict: false }).compile(schema);
  const answer = round.answer();
  assert.deepEqual(
    answer?.comparisons?.map(({ preference }) => preference),
    [{ says: "prefers", option: "no-difference" }, { says: "no-difference" }],
  );
  assert.ok(isAnswer(answer));
  const [first, ...others] = answer?.comparisons ?? [];
  for (const preference of [
    { says: "no-difference", option: "zebrafish" },
    { says: "prefers" },
    "no-difference",
  ]) {
    assert.ok(!isAnswer({ ...answer, comparisons: [{ ...first, preference }, ...others] }));
  }
});

test("The terminal told a choice before the end, or the end did not tell the letters.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  await say({}, prefer("A"));
  await say({}, prefer("B"));
  await say({}, prefer("B"), tie);
  await round.heard(({ data }) => data.answered === 2);
  const before = round.events();
  assert.deepEqual(
    before.map(({ text }) => text),
    ["Frog Hop, round 2: 1 of 2 answered.", "Frog Hop, round 2: 2 of 2 answered."],
  );
  const fields = ["round", "answered", "of", "isFinished", "file"];
  assert.ok(before.every(({ data }) => Object.keys(data).join() === fields.join()));

  await say({ isFinished: true });
  await round.heard(({ name }) => name === "look.finished");
  const last = round.events().at(-1);
  const comparisons = round.answer()?.comparisons ?? [];
  assert.deepEqual(last?.data.comparisons, comparisons);
  const [chosen, other] = (comparisons[0]?.options ?? []).toReversed();
  const sentence = `${chosen?.name} (B), not ${other?.name} (A).`;
  assert.ok(last?.text.includes(sentence), last?.text);
  assert.match(last?.text ?? "", /No difference between \w+ \(A\) and \w+ \(B\)\./);
});

test("Words that came after the end were not told.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  await say({ isFinished: true }, tie, tie);
  await say({ words: "The frogs are too small." });
  await round.stop();
  assert.deepEqual(
    round.events().map(({ name }) => name),
    ["look.finished", "look.answered", "look.closed"],
  );
  assert.match(round.events()[1]?.text ?? "", /“The frogs are too small\.”/);
});

test("A round that showed its names before, or that was changed after its end, went on as blind.", async () => {
  const seen = openPracticeRound(blindRound());
  const { comparisons: _none, ...named } = {
    ...JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../schemas/examples/design-answer.example.json"),
        "utf8",
      ),
    ),
    round: "blind-1",
  };
  seen.put(seen.answerFile, JSON.stringify(named));
  await assert.rejects(seen.start(), /answered before with the names in sight/);
  assert.deepEqual(seen.answer(), named);

  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  await say({ isFinished: true }, tie, tie);
  await round.stop();
  const { questions } = blindRound();
  round.put(
    join(round.folder, "round.json"),
    JSON.stringify(blindRound({ questions: questions.slice(1) })),
  );
  await assert.rejects(round.start(), /changed after that/);
});

test("A question whose options changed kept a choice that no longer fits, or lost its words.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const opening = await openBlind(home);
  const replies = opening.answer.replies.map((one) => ({
    ...one,
    words: "Mine.",
    preference: tie,
  }));
  await pageOf(home, opening)({ replies });
  await round.stop();
  const [water, frog] = blindRound().questions;
  const options = [...(water?.options ?? []), { ...frog?.options[0], id: "badger" }];
  round.put(
    join(round.folder, "round.json"),
    JSON.stringify(blindRound({ questions: [{ ...water, options }, frog] })),
  );
  const { answer } = await openBlind(await round.start());
  assert.deepEqual(
    answer.replies.map(({ preference, words }) => [preference, words]),
    [
      [null, "Mine."],
      [tie, "Mine."],
    ],
  );
});

test("A blind round began with an answer that had the names in it.", async () => {
  const round = openPracticeRound(blindRound());
  const example = join(import.meta.dirname, "../schemas/examples/design-answer.example.json");
  await assert.rejects(
    round.start("--practice", "--begin-with", example),
    /--begin-with is not for a blind round/,
  );
});

test("A round with names lost what was said while it was blind.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  await pageOf(home, await openBlind(home))({}, tie);
  const kept = round.answer() ?? null;
  assert.deepEqual(answerTo(smallRound(), "owner", kept).comparisons, kept?.comparisons);
});
