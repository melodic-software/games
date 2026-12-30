import assert from "node:assert/strict";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { limits } from "../core/limits.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { heardBy } from "./fixtures/places.ts";

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
const field = "About the whole page";

async function markIn(page: Page, person: Person, selector: string): Promise<void> {
  const box = await page.locator(selector).boundingBox();
  await person.mark((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
}

test("a dialog that keeps the focus does not take the words", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/trap");
  const person = await personAt(page);
  await page.click("#why");
  await person.press("Say what you want");
  await person.write("For the tool");
  assert.equal(await person.words(field), "For the tool");
  assert.equal(await page.inputValue("#why"), "");
});

test("a page that takes the focus does not get the next words", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/dialog");
  const person = await personAt(page);
  await person.press("Say what you want");
  await person.write("One");
  await page.evaluate(() => document.querySelector<HTMLElement>("#ask")?.focus());
  await person.write(" two");
  await page.evaluate(() => document.querySelector("dialog")?.showModal());
  await page.waitForFunction(() => document.querySelector("dialog > [data-screen-feedback]"));
  await person.write(" three");
  assert.equal(await person.words(field), "One two three");
  await page.click("#yes");
  const isInTool = await page.evaluate(() =>
    document.activeElement?.matches("[data-screen-feedback]"),
  );
  assert.equal(isInTool, false, "the person may leave");
});

test("a click into a frame leaves the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/prototype");
  const person = await personAt(page);
  await person.press("Say what you want");
  await person.write("One");
  const note = page.frameLocator("iframe").locator("#note");
  await note.click();
  await page.keyboard.type("Mine");
  assert.equal(await note.inputValue(), "Mine");
});

test("words that are dictated may come after the key", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Point");
  await markIn(page, person, "#save");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("This is too small");
  assert.equal(await person.words("Comment"), "This is too small");
});

test("a press that began in the tool marks nothing", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Point");
  await markIn(page, person, "#save");
  await person.write("Select these words");
  const place = await person.look((root) => {
    const { x, y } = root.activeElement?.getBoundingClientRect() ?? new DOMRect();
    return { x, y };
  });
  await page.mouse.move(place.x + 60, place.y + 10);
  await page.mouse.down();
  await page.mouse.move(5, 5, { steps: 4 });
  await page.mouse.up();
  assert.equal(await person.words("Comment"), "Select these words");
  const send = await person.look((root) => {
    const keys = [...root.querySelectorAll<HTMLElement>(".editor button")];
    const { x, y } = keys.at(-1)?.getBoundingClientRect() ?? new DOMRect();
    return { x: x + 5, y: y + 5 };
  });
  await page.mouse.click(send.x, send.y);
  await person.seesNoLonger("Add");
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await person.sees("Sent");
  assert.equal((await run(["comments"])).answer.isEditorOpen, false);
});

test("what is written while nobody can keep it is not lost", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, kill } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const isHeld = (): Promise<boolean> =>
    page.evaluate(() => Reflect.get(globalThis, "world").isHeld);
  await person.press("Point");
  await markIn(page, person, "#save");
  await person.write("Before");
  await person.sees("Not sent");

  await kill();
  await person.write(" and after");
  await page.keyboard.press("Enter");
  await person.sees("Not saved yet");
  await person.sees("Not connected");
  assert.equal(await person.words("Comment"), "Before and after");
  assert.equal(await isHeld(), false);
  await page.click("li button");
  await page.keyboard.press("s");
  const heard = await heardBy(page);
  assert.ok(heard.includes("click button") && heard.includes("keydown s"), "the page is free");

  await open("/page");
  await person.seesNoLonger("Not saved yet");
  assert.equal(await person.words("Comment"), "Before and after");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Add");
  const [{ comments }] = (await run(["listen"])).answer.batches;
  assert.deepEqual(
    comments.map((one: { words: string }) => one.words),
    ["Before and after"],
  );
  assert.equal(await isHeld(), false);
});

test("a program that slept keeps what was written meanwhile", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, signal } = await openLoop(cleanUp);
  const person = await personAt(await open("/page"));
  await person.press("Say what you want");
  signal("SIGSTOP");
  cleanUp.defer(() => signal("SIGCONT"));
  await person.write("Good morning");
  await person.sees("Not saved yet");
  signal("SIGCONT");
  await person.seesNoLonger("Not saved yet");
  await person.sees("Not sent");
  await person.press("Send all");
  await person.sees("Sent");
  assert.equal((await run(["comments"])).answer.comments[0].words, "Good morning");
});

test("the editor stays in a window that gets smaller", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/game");
  const person = await personAt(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await person.press("Point");
  await person.mark(700, 200);
  await page.setViewportSize({ width: 700, height: 720 });
  await person.isInWindow("Comment");
  const right = await person.look(
    (root) => root.querySelector(".editor")?.getBoundingClientRect().right,
  );
  assert.ok(right && right <= 700);
});

test("a comment that is too long says which one it is", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  for (const words of ["Short", "a".repeat(limits.letters + 1)]) {
    await person.press("Say what you want");
    await page.keyboard.insertText(words);
    await page.keyboard.press("Enter");
    await person.sees("Not sent");
  }
  await person.press("Send all");
  await person.sees("Comment 2 is too long.");
  assert.equal((await run(["comments"])).answer.unsentCount, 2);
});

test("the agent is told when the page hears what is typed", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, site } = await openLoop(cleanUp);
  const first = await open("/page");
  assert.equal((await run(["comments"])).answer.limit, undefined);
  const [popup] = await Promise.all([
    first.waitForEvent("popup"),
    first.evaluate((address) => void window.open(address), `${site}/trap`),
  ]);
  await popup.waitForSelector("[data-screen-feedback]");
  const person = await personAt(popup);
  await person.press("Say what you want");
  await person.write("x");
  // Why: which of the two comes first in a new tab is up to the browser.
  const isHeard = (await heardBy(popup)).includes("keydown x");
  assert.equal((await run(["comments"])).answer.limit !== undefined, isHeard);
});

test("the next page opens in the tab that was used last", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, site } = await openLoop(cleanUp);
  const first = await open("/page");
  const [popup] = await Promise.all([
    first.waitForEvent("popup"),
    first.evaluate((address) => void window.open(address), `${site}/long`),
  ]);
  await popup.waitForSelector("[data-screen-feedback]");
  await run(["open", `${site}/next`]);
  assert.deepEqual([first.url(), popup.url()], [`${site}/page`, `${site}/next`]);
});
