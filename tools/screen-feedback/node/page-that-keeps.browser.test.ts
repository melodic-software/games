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
    await page.locator("#picture[title=Ready]").waitFor();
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
    await keeps([{ anchor: first, text: "The river is too" }]);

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
    await keeps([{ anchor: first, text: "The river is too wide", kind: "change" }]);
  });

  test("the tooltip of a kind says what the page says of it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open } = await pageThatKeeps(cleanUp);
    const person = await open();
    await page.mouse.click(first.x, first.y);
    await person.seesKey("Add");
    const tooltip = (): Promise<string | undefined> =>
      person.look((root) => root.querySelector(".tip:popover-open .tip-description")?.textContent);
    for (const [place, explains] of [
      [0.75, "It gets repaired."],
      [0.25, 'Says what this comment is: "Keep this"'],
    ] as const) {
      const row = await person.look((root) => {
        const {
          x = 0,
          y = 0,
          width = 0,
          height = 0,
        } = root.querySelector(".kind")?.getBoundingClientRect() ?? {};
        return { x, width, middle: y + height / 2 };
      });
      await page.mouse.move(row.x + place * row.width, row.middle);
      assert.equal(await valueAtLast(tooltip, explains), explains);
    }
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
      await undo();
      await person.seesNoKey("Add");
      await person.shows([]);
      await keeps([]);
    }
  });

  test("the page has its keys as soon as the comment is away", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open } = await pageThatKeeps(cleanUp);
    const person = await open();
    await page.mouse.click(first.x, first.y);
    await person.write("Wider");
    const hasFocus = await person.look((root) => {
      const { promise, resolve } = Promise.withResolvers<boolean>();
      const panel = root.querySelector(".desk.panel");
      const isAway = new MutationObserver(() => resolve(document.activeElement === root.host));
      const key = root.querySelector<HTMLElement>('[aria-label="Delete"]');
      if (panel && key) {
        isAway.observe(panel, { attributeFilter: ["hidden"] });
        key.focus();
        key.click();
      }
      return promise;
    });
    assert.equal(hasFocus, false);
  });

  test("the next click begins the next comment", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open, keeps } = await pageThatKeeps(cleanUp);
    const person = await open();
    await page.mouse.click(first.x, first.y);
    await person.seesKey("Add");
    await page.mouse.click(second.x, second.y);
    await person.press("Keep this");
    await person.shows(["1"]);
    await page.mouse.click(first.x, first.y);
    await person.write("More of it");
    await person.shows(["1", "2"]);
    await page.keyboard.press("Control+Enter");
    await person.seesNoKey("Add");
    await keeps([
      { anchor: second, text: "", kind: "keep" },
      { anchor: first, text: "More of it" },
    ]);
  });

  test("only the open comment is on the page, without what nobody takes", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, open, keeps } = await pageThatKeeps(cleanUp);
    const person = await open();
    const hasWindow = (): Promise<boolean> =>
      person.look((root) =>
        [...root.querySelectorAll(".desk, .editor")].some((one) => one.checkVisibility()),
      );
    assert.equal(await hasWindow(), false);
    await page.mouse.click(first.x, first.y);
    await person.write("Wider");
    for (const name of ["Send", "Point", "Hide this mark", "Collapse", "Settings"]) {
      await person.seesNoKey(name);
    }
    await page.evaluate(() => Reflect.get(globalThis, "closeComment")());
    await person.seesNoKey("Add");
    assert.equal(await hasWindow(), false);
    await keeps([{ anchor: first, text: "Wider" }]);
  });
});
