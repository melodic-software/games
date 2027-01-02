import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { openLoop, openWholeLoop } from "./fixtures/loop.ts";
import { minutesPass } from "./fixtures/pass-time.ts";
import { personAt } from "./fixtures/person.ts";
import { say, sendAll } from "./fixtures/work-on-page.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };

test("the page says itself how long ago something was", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await run(["progress", "Running all tests"]);
  await person.sees("Working\nRunning all tests");
  await minutesPass(page, 3);
  await person.sees("Working · ");
  assert.deepEqual(await person.hears(), ["Agent: Working. Running all tests"]);
  await minutesPass(page, 4);
  await person.sees("Not responding · ");
  await person.sees("Last: Running all tests");
  await minutesPass(page, 180);
  await person.sees("Not responding · 3 hr");
});

test("a new version is not loaded before all words are kept", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, signal } = await openWholeLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await say(person, "Too");
  await run(["reload"]);
  await person.sees("A new version");
  await page.evaluate(() => Reflect.set(window, "stays", true));
  signal("SIGSTOP");
  cleanUp.defer(() => signal("SIGCONT"));
  await person.write(" small");
  await person.press("Reload");
  await setTimeout(300);
  assert.equal(await page.evaluate(() => Reflect.has(window, "stays")), true);
  const loaded = page.waitForEvent("load");
  signal("SIGCONT");
  await loaded;
  assert.equal(await person.words("Comment"), "Too small");
});

test("the next page opens in the same tab, unless the person is writing", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, site, browser } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await page.evaluate(() => Object.assign(globalThis, { isTheSame: true }));
  await run(["open", `${site}/page`]);
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "isTheSame")), true);
  const elsewhere = await run(["open", `${site}/page`, "--attach", "http://127.0.0.1:1"]);
  assert.equal(elsewhere.exitCode, 1);
  assert.match(elsewhere.answer.next, / close /);

  await person.press("Whole page");
  assert.match((await run(["open", `${site}/next`])).answer.refused, /writing/);
  await person.write("One");
  await page.keyboard.press("Enter");
  assert.match((await run(["open", `${site}/next`])).answer.next, / listen /);
  await sendAll(person);

  const failed = await run(["open", "http://127.0.0.1:1/?token=Marzipan"]);
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.answer.refused.split("\n").length, 1);
  assert.equal(failed.answer.refused.includes("Marzipan"), false);
  assert.equal((await run(["open", `${site}/next`])).exitCode, 0);
  assert.equal(page.url(), `${site}/next`);
  assert.equal(browser.contexts().flatMap((context) => context.pages()).length, 1);
  await person.sees("/page\n1");
  await say(person, "Two");
  await sendAll(person);
  assert.deepEqual(
    await person.look((root) =>
      [...root.querySelectorAll(".threads .page, .threads .number")].map((one) => one.textContent),
    ),
    ["1", "/page", "1"],
  );
  await page.evaluate(() => history.pushState(null, "", "/page"));
  await person.sees("/next\n1");
  const { answer } = await run(["comments"]);
  assert.deepEqual(
    answer.comments.map((one: Record<string, unknown>) => [one.comment, one.number, one.page]),
    [
      ["c1", 1, `${site}/page`],
      ["c2", 1, `${site}/next`],
    ],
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
  const page = await open("/page");
  const person = await personAt(page);
  await say(person, "Too small");
  await sendAll(person);
  await run(["ack", (await run(["listen"])).answer.batches[0].id]);
  const said = (...numbers: readonly number[]): { input: string } => ({
    input: JSON.stringify(
      numbers.map((number) => ({ comment: `c${number}`, status: "done", text: "Larger" })),
    ),
  });
  const refused = async (input: string): Promise<string> => {
    const { exitCode, answer } = await run(["reply", "-"], { input });
    assert.equal(exitCode, 1);
    assert.equal((await run(["comments"])).answer.comments[0].status, "read");
    return answer.refused;
  };
  assert.match(await refused(said(1, 2).input), /There is no comment or request c2/);
  await say(person, "Not for the agent yet");
  assert.match(await refused(said(1, 2).input), /Comment c2 is not in the history/);
  const unexplained = '[{"comment":"c1","status":"done"},{"comment":"c1","status":"question"}]';
  assert.match(await refused(unexplained), /Say why for comment c1/);
  assert.equal((await run(["reply", "-"], said(1))).exitCode, 0);
  await page.keyboard.press("Escape");
  await person.press("Resolved");
  await person.sees("Larger");
});
