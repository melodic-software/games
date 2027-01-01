import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { browserNamed } from "@melodic-software/browser-launcher";

import { bundle } from "./bundle.ts";
import type { KeptSpot } from "./fixtures/page-that-keeps.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const first = { x: 200, y: 150 };
const second = { x: 400, y: 320 };

async function pageThatKeeps(cleanUp: AsyncDisposableStack) {
  const [script, site, browser] = await Promise.all([
    bundle("../node/fixtures/page-that-keeps.ts", { isModule: true }),
    servePages(cleanUp),
    (await browserNamed("local-chromium")).open(cleanUp),
  ]);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  async function open() {
    await page.goto(`${site}/next`);
    await page.addScriptTag({ content: script, type: "module" });
    const person = await personAt(page);
    await person.seesKey("Expand");
    return person;
  }
  const kept = (): Promise<KeptSpot[]> =>
    page.evaluate(() => JSON.parse(localStorage.getItem("spots of the page") ?? "[]"));
  const keeps = async (wanted: readonly KeptSpot[]): Promise<void> =>
    assert.deepEqual(await valueAtLast(kept, wanted), wanted);
  const opened = (): Promise<unknown[]> => page.evaluate(() => Reflect.get(globalThis, "opened"));
  return { page, open, keeps, opened };
}

suite("a page that keeps the comments itself", () => {
  test("a click of the page begins one, and no word of it is lost", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open, keeps, opened } = await pageThatKeeps(cleanUp);
    const before = await open();
    await page.mouse.click(first.x, first.y);
    await before.write("The river is too");
    await keeps([{ place: first, text: "The river is too" }]);

    const after = await open();
    await after.shows(["1"]);
    assert.deepEqual(await opened(), []);
    const { x, y } = await after.pinAt("1");
    await page.mouse.click(x, y);
    await valueAtLast(() => after.words("Comment"), "The river is too");
    assert.deepEqual(await opened(), [first]);
    await after.write(" wide");
    await after.press("Change this");
    await after.press("Add");
    await after.seesNoKey("Add");
    await keeps([{ place: first, text: "The river is too wide", kind: "change" }]);
  });

  test("nothing is left of a click that says nothing", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open, keeps } = await pageThatKeeps(cleanUp);
    const person = await open();
    for (const undo of [
      () => page.keyboard.press("Escape"),
      () => person.press("Close"),
      () => person.press("Delete"),
    ]) {
      await page.mouse.click(first.x, first.y);
      await person.seesKey("Add");
      await person.shows(["1"]);
      await undo();
      await person.seesNoKey("Add");
      await person.shows([]);
      await keeps([]);
    }
  });

  test("the next click begins the next comment", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open, keeps } = await pageThatKeeps(cleanUp);
    const person = await open();
    await page.mouse.click(first.x, first.y);
    await person.seesKey("Add");
    await page.mouse.click(second.x, second.y);
    await person.shows(["1"]);
    await person.press("Keep this");
    await page.mouse.click(first.x, first.y);
    await person.shows(["1", "2"]);
    await person.write("More of it");
    await page.keyboard.press("Control+Enter");
    await person.seesNoKey("Add");
    await keeps([
      { place: second, text: "", kind: "keep" },
      { place: first, text: "More of it" },
    ]);
  });

  test("it offers no way to send", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open } = await pageThatKeeps(cleanUp);
    const person = await open();
    await page.mouse.click(first.x, first.y);
    await person.write("Wider");
    await person.seesNoKey("Send");
    await person.press("Add");
    await person.press("Expand");
    await person.sees("Wider");
    await person.seesNoKey("Send all");
  });
});
