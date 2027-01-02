import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Ajv2020 } from "ajv/dist/2020.js";

import { answerTo } from "../core/answer.ts";
import type { BlindOpening, LetterPreference } from "../core/blind-round.ts";
import type { DesignAnswer } from "../core/generated/design-answer.ts";
import { openBlind, openRound, post, sendAnswer, sendBlind } from "./fixtures/fake-page.ts";
import {
  blindRound,
  hiddenWords,
  manyOptions,
  smallRound,
  variedRound,
} from "./fixtures/small-round.ts";
import { openPracticeRound, type PracticeRound } from "./fixtures/temporary-round.ts";

const tie: LetterPreference = { says: "no-difference" };
const prefer = (letter: string): LetterPreference => ({ says: "prefers", letter });
const schema = JSON.parse(
  readFileSync(join(import.meta.dirname, "../schemas/design-answer.schema.json"), "utf8"),
);

function pageOf(home: string, { visit, edition, plan, answer }: BlindOpening) {
  const knows = [answer.changedAt];
  let now = answer;
  return async (different: object, ...preferences: readonly (LetterPreference | null)[]) => {
    const replies = now.replies.map((one, index) => ({
      ...one,
      preference: preferences[index] ?? one.preference,
    }));
    const next = { ...now, replies, ...different, changedAt: now.changedAt + 1 };
    const response = await sendBlind(home, { visit, round: plan.id, edition, knows, answer: next });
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
const addressesIn = ({ plan }: Pick<BlindOpening, "plan">): string[] =>
  plan.questions.flatMap(({ options }) =>
    options.flatMap(({ shows }) => shows.map(({ address }) => address)),
  );
const filesShown = (home: string, opening: Pick<BlindOpening, "plan">): Promise<string[]> =>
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
  const named = await openPracticeRound(manyOptions({ isBlind: undefined })).start();
  const opening = await openRound(named);
  const inFile = await filesShown(named, opening);
  const fileOf = new Map(opening.plan.questions[0]?.options.map(({ id }, at) => [id, inFile[at]]));
  const [comparison] = round.answer()?.comparisons ?? [];
  const drawn = comparison?.options.map(({ id }) => fileOf.get(id));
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
  const narwhal = reveal?.["frog"]?.find(({ name }) => name === "Narwhal");
  assert.deepEqual(
    [narwhal?.doubt, narwhal?.aboutAt],
    ["Stegosaurus.", { noon: "Silken pumpernickel. At noon." }],
  );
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
  await round.heard(({ name }) => name === "design-round.finished");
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
    ["design-round.finished", "design-round.answered", "design-round.closed"],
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
  round.change(blindRound({ questions: questions.slice(1) }));
  await assert.rejects(round.start(), /changed after something was answered/);
});

const [water, frog] = blindRound().questions;
const badger = { ...frog?.options[0], id: "badger" };
const withThird = blindRound({
  questions: [{ ...water, options: [...water.options, badger] }, frog],
});

test("A page from before a change of the options named the wrong option at its end.", async () => {
  const round = openPracticeRound(withThird);
  const home = await round.start();
  const old = await openBlind(home);
  await round.stop();
  round.change(blindRound());
  await round.start();
  const replies = old.answer.replies.map((one) => ({ ...one, words: "Mine.", preference: tie }));
  const late = await pageOf(home, old)({ isFinished: true, replies });
  assert.deepEqual([late.status, /options have changed/.test(late.text)], [409, true]);
  const { refused, edition, sent } = round.history().at(-1);
  assert.deepEqual([refused, edition, sent.replies], [true, old.edition, replies]);

  const fresh = await openBlind(home);
  assert.notEqual(fresh.edition, old.edition);
  const [asked] = fresh.plan.questions;
  assert.deepEqual(
    asked?.options.map(({ id }) => id),
    ["A", "B"],
  );
  assert.deepEqual(
    fresh.answer.replies.map(({ preference }) => preference),
    [null, null],
  );
  const [address = ""] = addressesIn(old);
  assert.equal((await fetch(new URL(address, home))).status, 404);
});

test("A change of a question that was answered lost the choice and the words.", async () => {
  const changes: Readonly<Record<string, object>> = {
    "a question is gone": blindRound({ questions: [frog] }),
    "an option is new": withThird,
    "it asks something else": blindRound({
      questions: [{ ...water, question: "Which water is worse?" }, frog],
    }),
    "it points at something else": blindRound({
      questions: [{ ...water, moment: "Look at the frog." }, frog],
    }),
  };
  const said = [
    { preference: tie, words: "" },
    { preference: null, words: "Too loud." },
  ];
  for (const own of said) {
    const round = openPracticeRound(blindRound());
    const home = await round.start();
    const opening = await openBlind(home);
    const replies = opening.answer.replies.map((one, index) =>
      index === 0 ? { ...one, ...own } : one,
    );
    assert.equal((await pageOf(home, opening)({ replies })).status, 200);
    await round.stop();
    const kept = round.answer();
    for (const [what, next] of Object.entries(changes)) {
      round.change(next as ReturnType<typeof blindRound>);
      await assert.rejects(
        round.start(),
        /changed after something was answered\. Undoing the change is enough/,
        what,
      );
      assert.deepEqual(round.answer(), kept, what);
    }
  }
});

test("Another name for an option changed its letter, or stayed unknown.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  await pageOf(home, await openBlind(home))({}, prefer("A"));
  await round.stop();
  const order = orderIn(round.answer());
  const options = water.options.map((one) => ({ ...one, name: `New ${one.name}`, about: "New." }));
  round.change(blindRound({ questions: [{ ...water, options }, frog] }));
  await round.start();
  const { answer } = await openBlind(home);
  assert.deepEqual(answer.replies[0]?.preference, prefer("A"));
  assert.equal(orderIn(round.answer()), order);
  assert.match(round.answer()?.comparisons?.[0]?.options[0]?.name ?? "", /^New /);
});

test("Words vanished when the answers were deleted before a restart.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const old = await openBlind(home);
  await round.stop();
  rmSync(dirname(round.answerFile), { recursive: true });
  await round.start();
  const { status, text } = await pageOf(home, old)({ words: "Keep this." });
  assert.equal(status, 409);
  assert.doesNotMatch(text, /newer window/);
  const { refused, sent } = round.history().at(-1);
  assert.deepEqual([refused, sent.words], [true, "Keep this."]);
});

test("A header told the size or the date of a picture, and so which one is older.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const [address = ""] = addressesIn(await openBlind(home));
  for (const given of [{}, { method: "HEAD" }, { headers: { range: "bytes=1-2" } }]) {
    const response = await fetch(new URL(address, home), given);
    assert.equal(response.status, 200);
    for (const name of ["etag", "last-modified", "content-length", "content-range"]) {
      assert.equal(response.headers.get(name), null, name);
    }
  }
});

test("The terminal said that a finished round is not finished when nobody opened its page.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  await pageOf(home, await openBlind(home))({ isFinished: true }, tie, tie);
  await round.stop();
  await round.start();
  await round.stop();
  const last = round.events().at(-1);
  assert.equal(last?.text, "Frog Hop, round 2 is closed, finished, 2 of 2 answered.");
  assert.deepEqual(last?.data.comparisons, round.answer()?.comparisons);
});

test("A blind round began with an answer that had the names in it.", async () => {
  const round = openPracticeRound(blindRound());
  const example = join(import.meta.dirname, "../schemas/examples/design-answer.example.json");
  await assert.rejects(
    round.start("--practice", "--begin-with", example),
    /--begin-with is not for a blind round/,
  );
});

test("A begun blind round was opened with names, and then went on as blind.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const isRefused = async (when: string): Promise<void> => {
    await round.stop();
    const kept = round.answer();
    round.change(blindRound({ isBlind: undefined }));
    await assert.rejects(round.start(), /begun blind and cannot be opened with names/, when);
    assert.deepEqual(round.answer(), kept, when);
    round.change(blindRound());
    await round.start();
  };
  await isRefused("before the first answer");
  await pageOf(home, await openBlind(home))({}, prefer("A"));
  await isRefused("after an answer");
  await pageOf(home, await openBlind(home))({ isFinished: true }, prefer("A"), tie);
  await isRefused("after the end");
});

function swapPictures({ folder }: PracticeRound): void {
  const [one, other, aside] = ["thundercloud.png", "gingerbread.png", "aside"].map((name) =>
    join(folder, "pictures", name),
  ) as [string, string, string];
  renameSync(one, aside);
  renameSync(other, one);
  renameSync(aside, other);
}

test("Pictures were swapped after an answer, and the result named the wrong option.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  await pageOf(home, await openBlind(home))({}, prefer("A"));
  const kept = round.answer();
  await round.stop();
  swapPictures(round);
  await assert.rejects(
    round.start(),
    /changed after something was answered\. Undoing the change is enough/,
  );
  assert.deepEqual(round.answer(), kept);
  swapPictures(round);
  await round.start();
  assert.deepEqual((await openBlind(home)).answer.replies[0]?.preference, prefer("A"));
});

test("Pictures were swapped while the page was open, and its choice was taken.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const old = await openBlind(home);
  swapPictures(round);
  assert.equal((await pageOf(home, old)({}, prefer("A"))).status, 409);
  const fresh = await openBlind(home);
  assert.notEqual(fresh.edition, old.edition);
  const say = pageOf(home, fresh);
  assert.equal((await say({}, prefer("A"))).status, 200);
  swapPictures(round);
  assert.equal((await say({}, prefer("B"))).status, 423);
});

test("A round could not go on, and only the person heard of it.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const blocked = () => round.events().filter(({ name }) => name === "design-round.blocked");
  const first = pageOf(home, await openBlind(home));
  swapPictures(round);
  assert.equal((await first({}, prefer("A"))).status, 409);
  const say = pageOf(home, await openBlind(home));
  await say({}, prefer("A"));
  assert.deepEqual(blocked(), [], "without an answer the round goes on");

  swapPictures(round);
  const why = "because its questions, options or files were changed after something was answered.";
  const told = `This round cannot go on, ${why} The earlier answers are saved. You can close this page.`;
  assert.deepEqual(await say({}, prefer("B")), { status: 423, text: told });
  for (const _again of [1, 2]) {
    assert.equal(await (await post(`${home}opening`, {})).text(), told);
  }
  await round.heard(({ name }) => name === "design-round.blocked");
  const [event, ...others] = blocked();
  assert.deepEqual(others, [], "it is told once");
  assert.equal(
    event?.text,
    `Frog Hop, round 2 cannot go on, ${why} Undoing the change is enough: once the command runs, the page goes on after a reload. Otherwise the round needs another id. The answer: ${event?.data.file}`,
  );
  assert.deepEqual([event?.data.answered, event?.data.isFinished], [1, false]);
  assert.deepEqual(
    hiddenWords.filter((word) => JSON.stringify(event).includes(word)),
    [],
  );

  swapPictures(round);
  const back = pageOf(home, await openBlind(home));
  assert.equal((await back({}, prefer("B"))).status, 200, "the change was undone");
  swapPictures(round);
  await back({}, prefer("A"));
  await round.stop();
  assert.equal(blocked().length, 2, "another change is told again");
});

test("Practice said that it cannot go on, though it only begins anew.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start("--practice");
  const say = pageOf(home, await openBlind(home));
  await say({}, prefer("A"));
  swapPictures(round);
  const { status, text } = await say({}, prefer("B"));
  assert.deepEqual([status, /options have changed/.test(text)], [409, true]);
  await openBlind(home);
  await round.stop();
  assert.ok(round.events().every(({ name }) => name !== "design-round.blocked"));
});

test("What no page of this round sent was told of new letters, and was written down.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const { visit, edition, answer } = await openBlind(home);
  const before = round.history().length;
  const unknown = { visit, edition: "unknown", knows: [0], answer };
  for (const [sent, reason] of [
    [{}, /no answer to a round/],
    [{ ...unknown, round: "blind-1", edition: 7 }, /no answer to a round/],
    [{ ...unknown, round: "blind-1", answer: "B" }, /no answer to a round/],
    [{ ...unknown, round: "blind-2" }, /belongs to another round/],
    [{ ...unknown, edition, round: "blind-2" }, /belongs to another round/],
  ] as const) {
    const response = await post(`${home}answer`, sent);
    assert.equal(response.status, 400);
    assert.match(await response.text(), reason);
  }
  assert.equal(round.history().length, before);
});

test("After the end a choice could change once the file of the answer was gone.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  await say({ isFinished: true }, prefer("A"), tie);
  const kept = round.answer();
  rmSync(round.answerFile);
  assert.equal((await say({}, prefer("B"))).status, 403);
  assert.equal(existsSync(round.answerFile), false);
  assert.equal((await say({ words: "Said later." })).status, 200);
  assert.deepEqual(round.answer()?.comparisons, kept?.comparisons);
});

test("A new title of the round never reached the kept answer.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  await pageOf(home, await openBlind(home))({}, prefer("A"));
  await round.stop();
  const kept = round.answer();
  round.change(blindRound({ title: "Frog Hop, the second round" }));
  await round.start();
  assert.deepEqual(round.answer(), { ...kept, title: "Frog Hop, the second round" });
});

function canBeRead(file: string): boolean {
  try {
    return readFileSync(file).length > 0;
  } catch {
    return false;
  }
}
const pictureOf = ({ folder }: PracticeRound): string => join(folder, "pictures/thundercloud.png");

test("A file that was missing for a while broke the round, or lost an answer.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  await say({}, prefer("A"));
  const kept = round.answer();
  const aside = join(round.folder, "aside");
  renameSync(pictureOf(round), aside);
  const before = round.history().length;
  const reason = /^A file of this round cannot be shown\./;
  for (const late of [await say({}, prefer("B")), await say({}, prefer("B"))]) {
    assert.deepEqual([late.status, reason.test(late.text)], [503, true], late.text);
  }
  const noted = round.history().slice(before);
  assert.deepEqual(
    noted.map(({ refused, sent }) => [refused, sent.replies[0].preference]),
    [[true, prefer("B")]],
    "what is sent again and again is noted once",
  );
  const opening = await post(`${home}opening`, {});
  assert.deepEqual([opening.status, reason.test(await opening.text())], [503, true]);
  assert.deepEqual(round.answer(), kept);

  renameSync(aside, pictureOf(round));
  assert.equal((await say({}, prefer("B"))).status, 200);
  assert.deepEqual((await openBlind(home)).answer.replies[0]?.preference, prefer("B"));
});

test("A file was missing after the start, and only the person heard of it.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  const aside = join(round.folder, "aside");
  const blocked = () => round.events().filter(({ name }) => name === "design-round.blocked");
  renameSync(pictureOf(round), aside);
  for (const _again of [1, 2]) {
    assert.equal((await say({}, prefer("A"))).status, 503);
    assert.equal((await post(`${home}opening`, {})).status, 503);
  }
  await round.heard(({ name }) => name === "design-round.blocked");
  const [event, ...others] = blocked();
  assert.deepEqual(others, [], "it is told once");
  assert.equal(
    event?.text,
    `Frog Hop, round 2 cannot go on, because a file of it is missing, cannot be read or cannot be copied. Its name is not told here, because the person may see this. Look at every file that the round names. It goes on by itself once the file can be shown. The answer: ${event?.data.file}`,
  );
  assert.deepEqual(
    hiddenWords.filter((word) => JSON.stringify(event).includes(word)),
    [],
  );

  renameSync(aside, pictureOf(round));
  assert.equal((await say({}, prefer("A"))).status, 200);
  await round.heard(({ text }) => text === "Frog Hop, round 2: 1 of 2 answered.");
  renameSync(pictureOf(round), aside);
  await say({}, prefer("B"));
  renameSync(join(round.folder, "pictures/gingerbread.png"), pictureOf(round));
  renameSync(aside, join(round.folder, "pictures/gingerbread.png"));
  await say({}, prefer("B"));
  await round.stop();
  const [, gone, changed, ...more] = blocked();
  assert.match(gone?.text ?? "", /a file of it is missing/, "it is told again after it went on");
  assert.match(changed?.text ?? "", /files were changed/, "another reason is told as well");
  assert.deepEqual(more, []);
});

test("The agent was told of a missing file after the end, when nothing waits for it.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const opening = await openBlind(home);
  await pageOf(home, opening)({ isFinished: true }, tie, tie);
  rmSync(pictureOf(round));
  await filesShown(home, opening);
  await round.stop();
  assert.ok(round.events().every(({ name }) => name !== "design-round.blocked"));
});

test("A program with names that ran already wrote over the answer of a blind round.", async () => {
  const blind = openPracticeRound(blindRound());
  const named = openPracticeRound(
    smallRound({ id: "blind-1", answers: dirname(blind.answerFile) }),
  );
  const address = await named.start();
  const { visit, edition } = await openRound(address);
  const home = await blind.start();
  const why = "begun blind and cannot be opened with names";
  const told = `This round cannot go on, because it was ${why}. The earlier answers are saved. You can close this page.`;
  const refused = async (when: string): Promise<void> => {
    const kept = blind.answer();
    const answer = {
      ...answerTo(smallRound(), "owner", null),
      round: "blind-1",
      changedAt: 1,
      words: when,
    };
    for (const response of [
      await sendAnswer(address, { visit, edition, knows: [0, kept?.changedAt ?? 0], answer }),
      await post(`${address}opening`, {}),
    ]) {
      assert.deepEqual([response.status, await response.text()], [423, told], when);
    }
    assert.deepEqual(blind.answer(), kept, when);
    assert.equal(blind.history().at(-1).refused, true, "what was sent is not lost");
  };
  await refused("before the first answer");
  await pageOf(home, await openBlind(home))({}, prefer("A"));
  await refused("after an answer");
  const [event, ...others] = named.events();
  assert.deepEqual([event?.name, others], ["design-round.blocked", []], "it is told once");
  assert.ok(event?.text.includes(why), event?.text);
});

test("A missing file gave out the letters anew.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const { edition } = await openBlind(home);
  const aside = join(round.folder, "aside");
  renameSync(pictureOf(round), aside);
  await post(`${home}opening`, {});
  renameSync(aside, pictureOf(round));
  assert.equal((await openBlind(home)).edition, edition);
});

test("After the end a changed file blocked words, or let a choice change.", async () => {
  const round = openPracticeRound(blindRound());
  const home = await round.start();
  const say = pageOf(home, await openBlind(home));
  await say({ isFinished: true }, prefer("A"), tie);
  const kept = round.answer()?.comparisons;
  const stillAddsWords = async (when: string, own = say): Promise<void> => {
    const late = await own({}, prefer("B"));
    assert.deepEqual([late.status, /choices are fixed/.test(late.text)], [403, true], when);
    assert.equal((await own({ words: when })).status, 200, when);
    assert.deepEqual([round.answer()?.words, round.answer()?.comparisons], [when, kept]);
  };
  swapPictures(round);
  await stillAddsWords("swapped");
  await stillAddsWords("swapped and loaded again", pageOf(home, await openBlind(home)));
  await round.stop();
  await round.start();
  await stillAddsWords("swapped and started again", pageOf(home, await openBlind(home)));
  rmSync(pictureOf(round));
  await stillAddsWords("missing and loaded again", pageOf(home, await openBlind(home)));
});

test("The terminal named the file of an option before the end.", async (t) => {
  const round = openPracticeRound(variedRound());
  const home = await round.start();
  const opening = await openBlind(home);
  const closed = ["thundercloud.png", "didgeridoo.wav"].map((name) =>
    join(round.folder, "pictures", name),
  );
  for (const file of closed) {
    chmodSync(file, 0);
  }
  if (closed.some(canBeRead)) {
    t.skip("Whoever runs this may open every file");
    return;
  }
  const statuses = await Promise.all(
    addressesIn(opening).map(async (address) => (await fetch(new URL(address, home))).status),
  );
  assert.deepEqual(
    [404, 500].map((refused) => statuses.filter((status) => status === refused).length),
    [2, 1],
  );
  assert.equal((await pageOf(home, opening)({}, tie)).status, 503);
  await round.stop();
  assert.match(round.said(), /EACCES/);
  const names = [...hiddenWords, "didgeridoo", "marimba", round.folder];
  assert.deepEqual(
    names.filter((name) => round.said().includes(name)),
    [],
  );
});
