import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { copyOfTool, type Loop, openWholeLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { heardBy } from "./fixtures/places.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };
const field = "Comment";

async function save(page: Page, path: string, text: string): Promise<Person> {
  await page.evaluate(() => {
    const renewed = new Promise<void>((resolve) => {
      new MutationObserver((changes, observer) => {
        const added = changes.flatMap(({ addedNodes }) => [...addedNodes]);
        if (added.some((one) => one instanceof Element && one.matches("[data-screen-feedback]"))) {
          observer.disconnect();
          resolve();
        }
      }).observe(document.documentElement, { childList: true });
    });
    Object.assign(globalThis, { renewed });
  });
  writeFileSync(path, text);
  await page.evaluate(() => Reflect.get(globalThis, "renewed"));
  return personAt(page);
}

test(
  "a saved change of the tool reaches the open window, and nothing is lost",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const tool = copyOfTool(cleanUp);
    const { open, run, site } = await openWholeLoop(cleanUp, tool);
    const page = await open("/page");
    const before = await personAt(page);
    await before.press("Whole page");
    await before.write("Half");

    const texts = join(tool, "browser", "screen-feedback.en.json");
    const old = readFileSync(texts, "utf8");
    const changed = await save(page, texts, old.replace('": "Offline"', '": "Nobody is here"'));
    await changed.sees("Nobody is here");
    await changed.write(" written");
    assert.equal(await changed.words(field), "Half written");
    assert.deepEqual(await heardBy(page), []);
    assert.equal((await run(["comments"])).answer.limit, undefined);

    const mended = await save(page, texts, old);
    await mended.sees("Offline");
    assert.equal(await mended.words(field), "Half written");
    await page.keyboard.press("Enter");
    await mended.sees("Not sent");
    for (const words of ["Once more", "And again"]) {
      await mended.press("Whole page");
      await mended.write(words);
      await page.keyboard.press("Enter");
      await mended.sees(words);
    }
    const numbers = await mended.look((root) =>
      [...root.querySelectorAll(".thread .number")].map((one) => one.textContent).filter(Boolean),
    );
    assert.deepEqual(numbers, ["1", "2", "3"]);

    const said = await run(["comments"]);
    assert.deepEqual([said.answer.unsentCount, said.answer.update], [3, undefined]);
    appendFileSync(join(tool, "core", "text.ts"), "\n");
    assert.match((await run(["comments"])).answer.update, /close the session and open the page/);
    writeFileSync(texts, old.replace('": "Unread"', '": "Nobody is here"'));
    await mended.press("Send all");
    await mended.sees("Sent");
    await run(["open", `${site}/next`]);
    await (await personAt(page)).sees("Unread");
  },
);

test("a tool that does not build says where the mistake is", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const tool = copyOfTool(cleanUp);
  const { open } = await openWholeLoop(cleanUp, tool);
  appendFileSync(join(tool, "browser", "words-field.ts"), "const ( = 1;\n");
  await assert.rejects(open("/page"), /did not start.*words-field\.ts:\d+/);
});

async function problemIs(ask: Loop["ask"], expected: RegExp): Promise<void> {
  const signal = AbortSignal.timeout(5_000);
  let problem = "";
  while (!expected.test(problem)) {
    assert.equal(signal.aborted, false, `The agent reads "${problem}", not ${expected}.`);
    await setTimeout(20);
    problem = String((await ask({ word: "comments" })).problem);
  }
}

test(
  "the person keeps the tool, and the agent hears why, until a save works again",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const tool = copyOfTool(cleanUp);
    const { open, run, ask } = await openWholeLoop(cleanUp, tool);
    const page = await open("/page");
    const first = await personAt(page);
    await first.press("Whole page");
    await first.write("Half");

    const desk = join(tool, "browser", "desk", "desk.ts");
    const good = readFileSync(desk, "utf8");
    writeFileSync(desk, `${good}const ( = 1;\n`);
    await problemIs(ask, /does not build.*version before it.*desk\.ts:\d+/);
    const start = "browser/open-feedback.ts";
    const crashes: readonly (readonly [string, string, string])[] = [
      [start, "const isOutermost =", 'throw new Error("at once");\nconst isOutermost ='],
      [
        start,
        "  const focus = ",
        '  if (door) throw new Error("while it is made");\n  const focus = ',
      ],
      [start, "    desk?.show(view);", '    throw new Error("at the first look");'],
    ];
    writeFileSync(desk, good);
    await problemIs(ask, /^undefined$/);
    let words = "Half";
    for (const [path, old, broken] of crashes) {
      const file = join(tool, path);
      const before = readFileSync(file, "utf8");
      assert.ok(before.includes(old));
      writeFileSync(file, before.replace(old, broken));
      await problemIs(
        ask,
        new RegExp(`fails when it starts.*version before it.*${broken.match(/"(.+)"/)?.[1]}`),
      );
      const person = await personAt(page);
      const read = async (): Promise<string> => {
        const begun = Date.now();
        try {
          return await person.words(field);
        } catch (error) {
          const said = String(error).replaceAll("\n", " ").slice(0, 300);
          const again = await person
            .words(field)
            .catch((why: unknown) => String(why).slice(0, 200));
          process.stderr.write(
            `SEEN missed after ${Date.now() - begun} ms: ${said}\nSEEN then the field has "${again}", wanted "${words}"\n`,
          );
          return "";
        }
      };
      assert.equal(await valueAtLast(read, words), words);
      await person.write(" more");
      words += " more";
      assert.equal(await person.words(field), words);
      for (const isOn of [true, false]) {
        await page.keyboard.press("Alt+Shift+F");
        await page.waitForFunction(
          (wanted) => (getComputedStyle(document.body).cursor === "crosshair") === wanted,
          isOn,
          { timeout: 5_000 },
        );
      }
      writeFileSync(file, before);
      await problemIs(ask, /^undefined$/);
    }
    const heard = await heardBy(page);
    assert.deepEqual(
      heard.filter((one) => !/Alt|Shift|selectionchange/.test(one)),
      [],
    );

    const file = join(tool, "browser", "desk", "keys.ts");
    const shortcut = "if (!event.repeat) {";
    const works = readFileSync(file, "utf8");
    assert.ok(works.includes(shortcut));
    const failsLater = works.replace(shortcut, `throw new Error("x");${shortcut}`);
    await (await save(page, file, failsLater)).seesKey("Send all");
    await page.keyboard.press("Alt+Shift+F");
    assert.equal((await run(["comments"])).answer.problem, undefined);
    await page.reload();
    const last = await personAt(page);
    await last.seesKey("Send all");
    assert.equal(await last.words(field), words);
  },
);

test(
  "the agent hears that the tool fails from the start, and a save helps",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const tool = copyOfTool(cleanUp);
    const { open, run } = await openWholeLoop(cleanUp, tool);
    const file = join(tool, "browser", "open-feedback.ts");
    const good = readFileSync(file, "utf8");
    writeFileSync(
      file,
      good.replace("  function begin(): void {", '$&\n    throw new Error("no");'),
    );
    const page = await open("/page");
    assert.match((await run(["comments"])).answer.problem, /sees no tool.*Error: no$/);
    await (await save(page, file, good)).sees("Offline");
    assert.equal((await run(["comments"])).answer.problem, undefined);
  },
);
test(
  "words that nobody has saved outlive a tool that fails from the start",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const tool = copyOfTool(cleanUp);
    const { open, run, ask, kill } = await openWholeLoop(cleanUp, tool);
    const page = await open("/page");
    const before = await personAt(page);
    await before.sees("Offline");
    await kill();
    await before.press("Whole page");
    await before.write("Only on the page");
    await page.keyboard.press("Enter");
    await before.sees("Not saved yet");

    const file = join(tool, "browser", "open-feedback.ts");
    const good = readFileSync(file, "utf8");
    const saveWith = (old: string, broken: string): void =>
      writeFileSync(file, good.replace(old, broken));
    saveWith("  const focus = ", '  if (door) throw new Error("made");\n  const focus = ');
    await open("/page");
    assert.match((await run(["comments"])).answer.problem, /sees no tool.*Error: made$/);
    saveWith("    desk?.show(view);", '    throw new Error("shown");');
    await problemIs(ask, /sees no tool.*Error: shown$/);
    const after = await save(page, file, good);
    await problemIs(ask, /^undefined$/);
    await after.seesKey("Send all");
    assert.equal(await after.words("Comment"), "Only on the page");
    assert.equal((await run(["comments"])).answer.unsentCount, 1);
  },
);
