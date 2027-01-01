import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { browserNamed } from "@melodic-software/browser-launcher";
import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { changedRequest } from "../core/fixtures/changed-request.ts";
import { callProcess } from "./call-process.ts";
import { storeIn } from "./find-store.ts";
import { openLoop, openWholeLoop } from "./fixtures/loop.ts";
import { servePages } from "./fixtures/pages.ts";
import { minutesPass } from "./fixtures/pass-time.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { runProcess } from "./process.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};

async function say(person: Person, words: string): Promise<void> {
  await person.press("Whole page");
  await person.write(words);
}
async function sendAll(person: Person): Promise<void> {
  await person.press("Send all");
  await person.seesNoKey("Send all");
}

test("a program that is gone is noticed by itself", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, kill } = await openWholeLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  void run(["listen"]);
  await person.sees("Available");
  const begun = Date.now();
  await kill();
  await person.sees("Disconnected\nAsk the agent to open the page again");
  assert.ok(Date.now() - begun < 5000, `It took ${Date.now() - begun} ms.`);
  assert.equal((await run(["comments"])).exitCode, 3);
});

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

test(
  "a program that hangs is noticed as soon as the person comes to the panel",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, run, signal } = await openWholeLoop(cleanUp);
    const page = await open("/page");
    const person = await personAt(page);
    await person.sees("Offline");
    signal("SIGSTOP");
    cleanUp.defer(() => signal("SIGCONT"));
    const { x, y } = await person.look((root) => {
      const box = root.querySelector(".presence")?.getBoundingClientRect() ?? new DOMRect();
      return { x: box.x + 5, y: box.y + 5 };
    });
    await page.mouse.move(x, y);
    await person.sees("Disconnected");
    signal("SIGCONT");
    await person.sees("Offline");
    assert.equal((await run(["comments"])).exitCode, 0);
  },
);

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
  await person.press("Load");
  await setTimeout(300);
  assert.equal(await page.evaluate(() => Reflect.has(window, "stays")), true);
  const loaded = page.waitForEvent("load");
  signal("SIGCONT");
  await loaded;
  assert.equal(await person.words("Comment"), "Too small");
});

test("answers given while the session is gone outlive the next open", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, kill } = await openWholeLoop(cleanUp);
  const page = await open("/bays");
  const before = await personAt(page);
  const asked = JSON.stringify(changedRequest("choose", {}));
  assert.equal((await run(["request", "-"], { input: asked })).exitCode, 0);
  await before.sees("Cards");
  const asksBeforeClosing = (): Promise<boolean> =>
    page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));
  assert.equal(await asksBeforeClosing(), false);
  await kill();
  await before.press("Cards");
  assert.equal(await asksBeforeClosing(), true, "an answer that is not stored yet");

  await open("/bays");
  const after = await personAt(page);
  const chosen = (): Promise<number> =>
    after.look((root) => root.querySelectorAll(".request-core :checked").length);
  assert.equal(await valueAtLast(chosen, 1), 1);
  assert.equal(await valueAtLast(asksBeforeClosing, false), false);
  await after.press("Send answers");
  const [{ responses }] = (await run(["listen"])).answer.batches;
  assert.deepEqual(responses[0].answers, [{ question: "layout", answer: "cards" }]);
});

test("a session that was killed at any step goes on with the next open", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, kill } = await openWholeLoop(cleanUp);
  const goOn = async (): Promise<{
    person: Person;
    unfinished: { comment: string }[];
    next: string;
  }> => {
    await kill();
    const { exitCode, answer } = await run(["comments"]);
    assert.equal(exitCode, 3);
    assert.match(answer.refused, /open the same page again/);
    const page = await open("/page");
    const { answer: again } = await run(["open", page.url()]);
    assert.equal(again.browser, "The browser that was joined");
    return { person: await personAt(page), unfinished: again.unfinished, next: again.next };
  };
  const first = await personAt(await open("/page"));
  await say(first, "Not sent yet");
  await first.seesKey("Send all");

  const { person } = await goOn();
  await person.seesKey("Send all");
  assert.equal(await person.words("Comment"), "Not sent yet");
  await sendAll(person);

  await goOn();
  const { answer: heard } = await run(["listen"]);
  await goOn();
  assert.deepEqual((await run(["listen"])).answer.batches, heard.batches);
  await run(["ack", heard.batches[0].id]);

  const { unfinished, next } = await goOn();
  assert.deepEqual(
    unfinished.map(({ comment }) => comment),
    ["c1"],
  );
  assert.match(next, / reply c1 in-progress/);
  assert.equal((await run(["reply", "c1", "done", "It is here now"])).exitCode, 0);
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
  assert.match(await refused(said(1, 2).input), /Comment c2 is not in the log/);
  const unexplained = '[{"comment":"c1","status":"done"},{"comment":"c1","status":"question"}]';
  assert.match(await refused(unexplained), /Say why for comment c1/);
  assert.equal((await run(["reply", "-"], said(1))).exitCode, 0);
  await page.keyboard.press("Escape");
  await person.press("Done");
  await person.sees("Larger");
});

test("the session ends some time after its last page was closed", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const site = await servePages(cleanUp);
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const browser = await (await browserNamed("local-chromium")).open(cleanUp);
  const { endpoint } = await browser.bind("person");
  const store = storeIn(folder);
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, idle: 2000 });
  await started.promise;
  await callProcess(store, { word: "open", url: `${site}/page`, attach: endpoint });
  cleanUp.defer(async () => void (await callProcess(store, { word: "close" })));
  const [page] = browser.contexts().flatMap((context) => context.pages());
  await page?.close();
  const isOver = await Promise.race([
    running.then(() => true),
    setTimeout(10_000, false, { ref: false }),
  ]);
  assert.equal(isOver, true);
});
