import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { comment, inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const pressedTool = (person: Person): Promise<string | null | undefined> =>
  person.look((root) => root.querySelector('.tool[aria-pressed="true"]')?.ariaLabel);
const isListSeen = (person: Person, list: string): Promise<boolean | undefined> =>
  list === "files"
    ? person.look((root) => root.querySelector(".all-files")?.checkVisibility())
    : person.look((root) => root.querySelector(".threads")?.checkVisibility());

async function openInPanel(cleanUp: AsyncDisposableStack) {
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 800 });
  const person = await personAt(page);
  await person.goToKey("Point");
  return { loop, page, person };
}

suite("the single-key shortcuts of the tools and lists", () => {
  test("each one does what its key does, while the person is in the tool", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openInPanel(cleanUp);
    for (const [letter, tool] of [
      ["p", "Point"],
      ["R", "Rectangle"],
      ["o", "Ellipse"],
      ["a", "Arrow"],
      ["d", "Pen"],
    ] as const) {
      await page.keyboard.press(letter);
      assert.equal(await valueAtLast(() => pressedTool(person), tool), tool);
      await page.keyboard.press("Escape");
      assert.equal(await valueAtLast(() => pressedTool(person), undefined), undefined);
      await person.goToKey("Point");
    }
    await page.keyboard.press("n");
    await person.sees("Add");
    await person.write("random");
    assert.equal(await person.words("Comment"), "random");
    await page.keyboard.press("Escape");
    await person.seesNoLonger("Add files");
    await page.locator("h1").click();
    await page.keyboard.press("r");
    assert.equal(await pressedTool(person), undefined, "it belongs to the page there");
  });

  test("a list is shown, and the same letter collapses the panel", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openInPanel(cleanUp);
    await comment(page, person, "#save");
    await person.goToKey("Point");
    const sees = async (list: string, wanted: boolean): Promise<void> =>
      assert.equal(await valueAtLast(() => isListSeen(person, list), wanted), wanted, list);
    await sees("comments", true);
    await page.keyboard.press("f");
    await sees("files", true);
    await sees("comments", false);
    await page.keyboard.press("f");
    await sees("files", false);
    await page.keyboard.press("c");
    await sees("comments", true);
    await loop.ask({
      word: "set",
      scope: "user",
      name: "windows.panel",
      value: { position: "left" },
    });
    await sees("files", true);
    await person.press("Collapse Files");
    await sees("files", false);
    await page.keyboard.press("f");
    await sees("files", true);
  });

  test("the tooltip names the letter, and the setting takes both away", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openInPanel(cleanUp);
    const tip = (): Promise<string | undefined> =>
      person.look((root) => {
        const card = root.querySelector(".tip:popover-open");
        return card?.querySelector("kbd:not([hidden])")?.textContent ?? undefined;
      });
    const all = await person.look((root) =>
      [...root.querySelectorAll("[aria-keyshortcuts]")].map(
        (key) => key.getAttribute("aria-keyshortcuts") ?? "",
      ),
    );
    assert.equal(all.length, 9);
    assert.equal(new Set(all).size, all.length, `no letter stands for two parts: ${all.join()}`);
    await page.keyboard.press("ArrowRight");
    assert.equal(await valueAtLast(tip, "R"), "R");
    await loop.ask({ word: "set", scope: "user", name: "singleKeyShortcuts", value: false });
    const lettered = (): Promise<number> =>
      person.look((root) => root.querySelectorAll("[aria-keyshortcuts]").length);
    assert.equal(await valueAtLast(lettered, 0), 0);
    await page.keyboard.press("a");
    await page.keyboard.press("Enter");
    assert.equal(await valueAtLast(() => pressedTool(person), "Rectangle"), "Rectangle");
  });
});
