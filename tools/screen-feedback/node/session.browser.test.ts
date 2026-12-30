import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};

async function say(person: Person, words: string): Promise<void> {
  await person.press("Say what you want");
  await person.write(words);
}
async function sendAll(person: Person): Promise<void> {
  await person.sees("Send all");
  await person.press("Send all");
  await person.seesNoLonger("Send all");
}

test("a session that was killed at any step goes on with the next open", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, kill } = await openLoop(cleanUp);
  const goOn = async (): Promise<{ person: Person; unfinished: number[] }> => {
    await kill();
    const { exitCode, answer } = await run(["comments"]);
    assert.equal(exitCode, 3);
    assert.match(answer.refused, /Open the page again/);
    const page = await open("/page");
    return {
      person: await personAt(page),
      unfinished: (await run(["open", page.url()])).answer.unfinished,
    };
  };
  const first = await personAt(await open("/page"));
  await say(first, "Not sent yet");
  await first.sees("Not sent yet");

  const { person } = await goOn();
  await person.sees("Not sent yet");
  await sendAll(person);

  await goOn();
  const { answer: heard } = await run(["listen"]);
  await goOn();
  assert.deepEqual((await run(["listen"])).answer.batches, heard.batches);
  await run(["ack", heard.batches[0].id]);

  assert.deepEqual((await goOn()).unfinished, [1]);
  assert.equal((await run(["answer", "1", "done", "It is here now"])).exitCode, 0);
  await goOn();
  assert.equal((await run(["comments"])).answer.comments[0].status, "done");
});

test("the next page opens in the same tab, unless the person is writing", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, site, browser } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await page.evaluate(() => Object.assign(globalThis, { isTheSame: true }));
  await run(["open", `${site}/page`]);
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "isTheSame")), true);

  await person.press("Say what you want");
  assert.match((await run(["open", `${site}/next`])).answer.refused, /writing/);
  await person.write("One");
  await page.keyboard.press("Enter");
  assert.match((await run(["open", `${site}/next`])).answer.next, / listen /);
  await sendAll(person);

  assert.equal((await run(["open", `${site}/next`])).exitCode, 0);
  assert.equal(page.url(), `${site}/next`);
  assert.equal(browser.contexts().flatMap((context) => context.pages()).length, 1);
  await say(person, "Two");
  await sendAll(person);
  const { answer } = await run(["comments"]);
  assert.deepEqual(
    answer.comments.map(({ number }: { number: number }) => number),
    [1, 2],
  );
});

test("a command finds its session from a subfolder, and names the others", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, folder } = await openLoop(cleanUp);
  execFileSync("git", ["init", "--quiet", folder]);
  for (const name of ["deep", "other"]) {
    mkdirSync(join(folder, name));
  }
  execFileSync("git", ["init", "--quiet", join(folder, "other")]);
  const page = await open("/page");
  assert.equal((await run(["comments"], { from: join(folder, "deep") })).answer.page, page.url());
  const { exitCode, answer } = await run(["listen"], { from: join(folder, "other") });
  assert.equal(exitCode, 1);
  assert.deepEqual(
    answer.openElsewhere.map((one: { folder: string }) => one.folder),
    [folder],
  );
  const [{ store }] = answer.openElsewhere;
  assert.equal(
    (await run(["comments", "--store", store], { from: join(folder, "other") })).exitCode,
    0,
  );
});

test("of several answers all are stored or none", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const person = await personAt(await open("/page"));
  await say(person, "Too small");
  await sendAll(person);
  await run(["ack", (await run(["listen"])).answer.batches[0].id]);
  const said = (...numbers: readonly number[]): { input: string } => ({
    input: JSON.stringify(numbers.map((number) => ({ number, status: "done", words: "Larger" }))),
  });
  assert.equal((await run(["answer", "-"], said(1, 2))).exitCode, 1);
  assert.equal((await run(["comments"])).answer.comments[0].status, "received");
  assert.equal((await run(["answer", "-"], said(1))).exitCode, 0);
  await person.sees("Larger");
});
