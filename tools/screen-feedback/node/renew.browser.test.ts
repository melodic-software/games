import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { copyOfTool, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { heardBy } from "./fixtures/places.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
const field = "About the whole page";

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
    const { open, run, site } = await openLoop(cleanUp, tool);
    const page = await open("/page");
    const before = await personAt(page);
    await before.press("Say what you want");
    await before.write("Half");

    const texts = join(tool, "browser", "screen-feedback.en.json");
    const old = readFileSync(texts, "utf8");
    const changed = await save(page, texts, old.replace("No agent yet", "Nobody is here"));
    await changed.sees("Nobody is here");
    await changed.write(" written");
    assert.equal(await changed.words(field), "Half written");
    assert.deepEqual(await heardBy(page), []);
    assert.equal((await run(["comments"])).answer.limit, undefined);

    writeFileSync(texts, "{");
    const mended = await save(page, texts, old);
    await mended.sees("No agent yet");
    assert.equal(await mended.words(field), "Half written");
    await page.keyboard.press("Enter");
    await mended.sees("Not sent");
    for (const words of ["Once more", "And again"]) {
      await mended.press("Say what you want");
      await mended.write(words);
      await page.keyboard.press("Enter");
      await mended.sees(words);
    }
    const numbers = await mended.look((root) =>
      [...root.querySelectorAll(".number")].map((one) => one.textContent).filter(Boolean),
    );
    assert.deepEqual(numbers, ["1", "2", "3"]);

    const said = await run(["comments"]);
    assert.deepEqual([said.answer.unsentCount, said.answer.update], [3, undefined]);
    appendFileSync(join(tool, "core", "words.ts"), "\n");
    assert.match((await run(["comments"])).answer.update, /close the session and open the page/);
    writeFileSync(texts, old.replace("No agent yet", "Nobody is here"));
    await mended.press("Send all");
    await mended.sees("Sent");
    await run(["open", `${site}/next`]);
    await (await personAt(page)).sees("No agent yet");
  },
);

test("a tool that does not build says where the mistake is", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const tool = copyOfTool(cleanUp);
  const { open } = await openLoop(cleanUp, tool);
  appendFileSync(join(tool, "browser", "words-field.ts"), "const ( = 1;\n");
  await assert.rejects(open("/page"), /did not start.*words-field\.ts:\d+/);
});
