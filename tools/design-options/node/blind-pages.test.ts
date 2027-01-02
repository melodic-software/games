import assert from "node:assert/strict";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { BlindOpening } from "../core/blind-round.ts";
import { openBlind, post, sendBlind } from "./fixtures/fake-page.ts";
import { blindPages, blindRoundOfPages } from "./fixtures/small-pages.ts";
import { hiddenWords } from "./fixtures/small-round.ts";
import { openPracticeRound, type PracticeRound } from "./fixtures/temporary-round.ts";

const inFrame = { headers: { "sec-fetch-dest": "iframe" } };

function openRoundOfPages(): PracticeRound {
  const round = openPracticeRound(blindRoundOfPages());
  for (const [file, content] of Object.entries(blindPages)) {
    round.put(join(round.folder, file), content);
  }
  return round;
}
const addressesIn = ({ plan }: BlindOpening): string[] =>
  plan.questions.flatMap(({ options }) =>
    options.flatMap(({ shows }) => shows.map(({ address }) => address)),
  );
function choose(home: string, { visit, edition, plan, answer }: BlindOpening, isFinished = false) {
  const replies = answer.replies.map((one) => ({
    ...one,
    preference: { says: "prefers", letter: "A" } as const,
  }));
  const next = { ...answer, replies, isFinished, changedAt: answer.changedAt + 1 };
  const knows = [answer.changedAt];
  return sendBlind(home, { visit, round: plan.id, edition, knows, answer: next });
}
function swapPages({ folder }: PracticeRound): void {
  const [one = "", other = ""] = Object.keys(blindPages).map((file) => join(folder, file));
  const aside = join(folder, "aside");
  renameSync(one, aside);
  renameSync(other, one);
  renameSync(aside, other);
}

async function firstPartOf({ body }: Response): Promise<string> {
  for await (const part of body ?? []) {
    return Buffer.from(part).toString();
  }
  return "";
}

test("Something that the server sent before the end said which page is which.", async () => {
  const round = openRoundOfPages();
  const home = await round.start();
  const got: string[] = [];
  async function read(address: string, asked: Promise<Response>): Promise<Response> {
    const response = await asked;
    const isEndless = response.headers.get("content-type") === "text/event-stream";
    const content = await (isEndless ? firstPartOf(response) : response.text());
    got.push([address, JSON.stringify([...response.headers]), content].join("\n"));
    return response;
  }
  const opening = await openBlind(home);
  await read("opening", post(`${home}opening`, {}));
  const addresses = addressesIn(opening);
  assert.equal(addresses.length, 2);

  const ofTool = await read("", fetch(home));
  const rules = ofTool.headers.get("content-security-policy") ?? "";
  assert.match(
    rules,
    /frame-src http:\/\/127\.0\.0\.1:\d+\/shows\/ http:\/\/localhost:\d+\/shows\/;?/,
  );
  assert.ok(!addresses.some((one) => rules.includes(one)), "their order is that of the round file");
  for (const address of addresses) {
    const page = await read(address, fetch(new URL(address, home), inFrame));
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-security-policy") ?? "", /sandbox allow-scripts/);
    for (const name of ["etag", "last-modified", "content-length"]) {
      assert.equal(page.headers.get(name), null, name);
    }
    await read(address, fetch(new URL(address, home)));
    await read(address, fetch(new URL(address.replace("/shows/", "/here/"), home)));
  }
  const replaced = `replaced/${opening.plan.id}/${opening.edition}/${opening.visit}`;
  for (const address of ["main.ts", "shows/", "shows/0", "here/0", "files", replaced]) {
    await read(address, fetch(new URL(address, home)));
  }
  await read("answer", choose(home, await openBlind(home)));
  await round.heard(({ data }) => data.answered === 1);
  got.push(JSON.stringify(round.events()));
  const leaksIn = (texts: readonly string[]): string[] =>
    hiddenWords.filter((word) =>
      texts.some((text) => text.toLowerCase().includes(word.toLowerCase())),
    );
  assert.deepEqual(leaksIn(got), []);

  const end = await choose(home, await openBlind(home), true);
  assert.deepEqual(
    leaksIn([await end.text()]),
    hiddenWords.filter((word) => /^(Nar|Silk|Steg|Plat|Wool|Pter)/.test(word)),
    "the same search finds both options after the end",
  );
});

test("After another draw, a page was not shown, or ran without its rules.", async () => {
  const practice = openRoundOfPages();
  const real = openRoundOfPages();
  const homes = [await practice.start("--practice"), await real.start()];
  for (const home of homes) {
    const first = await openBlind(home);
    swapPages(practice);
    swapPages(real);
    const second = await openBlind(home);
    assert.notEqual(second.edition, first.edition);
    for (const address of [...addressesIn(first), ...addressesIn(second)]) {
      const page = await fetch(new URL(address, home), inFrame);
      assert.equal(page.status, 200);
      assert.match(page.headers.get("content-security-policy") ?? "", /sandbox allow-scripts/);
      assert.equal((await fetch(new URL(address, home))).status, 403, "only inside a frame");
    }
  }
});

test("Pages were exchanged after an answer, and the choice counted for the other one.", async () => {
  const round = openRoundOfPages();
  const home = await round.start();
  assert.equal((await choose(home, await openBlind(home))).status, 200);
  const kept = round.answer();
  const opening = await openBlind(home);
  swapPages(round);
  const late = await choose(home, opening, true);
  assert.deepEqual([late.status, /files were changed/.test(await late.text())], [423, true]);
  await round.heard(({ name }) => name === "design-round.blocked");
  await round.stop();
  await assert.rejects(
    round.start(),
    /changed after something was answered\. Undoing the change is enough/,
  );
  assert.deepEqual(round.answer(), kept);

  swapPages(round);
  await round.start();
  const { answer } = await openBlind(home);
  assert.deepEqual(answer.replies[0]?.preference, { says: "prefers", letter: "A" });
});

test("A page was gone and only the person heard of it.", async () => {
  const round = openRoundOfPages();
  const home = await round.start();
  const [address = ""] = addressesIn(await openBlind(home));
  const blocked = () => round.events().filter(({ name }) => name === "design-round.blocked");
  const file = join(round.folder, Object.keys(blindPages)[0] ?? "");
  const other = join(round.folder, Object.keys(blindPages)[1] ?? "");
  for (const one of [file, other]) {
    renameSync(one, `${one}.away`);
  }
  const told = await fetch(new URL(address.replace("/shows/", "/here/"), home));
  assert.deepEqual(await told.json(), { isHere: true, isMissing: true });
  await round.heard(({ name }) => name === "design-round.blocked");
  assert.equal((await fetch(new URL(address, home), inFrame)).status, 404);
  assert.equal(blocked().length, 1, "it is told once");
  assert.deepEqual(
    hiddenWords.filter((word) => JSON.stringify(blocked()).includes(word)),
    [],
  );
});
