import assert from "node:assert/strict";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { limits } from "../core/limits.ts";
import { openLoop, openWholeLoop } from "./fixtures/loop.ts";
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

test("a popover of the page does not lie over the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Say what you want");
  await person.write("One");
  await page.evaluate(async () => {
    const hint = document.createElement("div");
    hint.id = "hint";
    hint.popover = "auto";
    hint.style.cssText = "inset: 0; width: 100vw; height: 100vh; background: gold";
    document.body.append(hint);
    hint.showPopover();
    await new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen)));
  });
  await person.write(" two");
  assert.equal(await page.locator("#hint").evaluate((hint) => hint.matches(":popover-open")), true);
  await person.press("Send");
  await person.sees("Sent");
});

const rewrite = (page: Page, isClosed: boolean): Promise<void> =>
  page.evaluate((isLast) => {
    document.open();
    document.write(
      "<!doctype html><title>New</title><script>heard = []; addEventListener('keydown', ({ key }) => heard.push('keydown ' + key), true)</script><button id=save>Save</button>",
    );
    if (isLast) {
      document.close();
    }
  }, isClosed);

test("a page that writes itself anew keeps the tool and the words", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, kill } = await openWholeLoop(cleanUp);
  const page = await open("/page");
  await (await personAt(page)).press("Say what you want");
  await page.keyboard.type("One");
  await page.evaluate(() => {
    const { documentElement: old } = document;
    const next = old.cloneNode(true) as Element;
    next.querySelector("[data-screen-feedback]")?.remove();
    old.replaceWith(next);
  });
  await page.waitForFunction(() => document.querySelector("[data-screen-feedback]:popover-open"));
  await page.keyboard.type(" and");
  assert.equal(await (await personAt(page)).words(field), "One and");
  const isTyping = (one: string): boolean => /^(key|beforeinput|input)/.test(one);
  assert.deepEqual((await heardBy(page)).filter(isTyping), []);
  assert.equal((await run(["comments"])).answer.limit, undefined);

  for (const isClosed of [true, false]) {
    await rewrite(page, isClosed);
    await page.waitForSelector("[data-screen-feedback]");
    await (await personAt(page)).sees("No agent is listening");
    await page.keyboard.type(isClosed ? " two" : " three");
  }
  assert.equal(await (await personAt(page)).words(field), "One and two three");
  assert.ok((await heardBy(page)).includes("keydown t"), "its scripts come before the tool");
  assert.match((await run(["comments"])).answer.limit, /hear what the person types/);

  await kill();
  await page.keyboard.type(" four");
  await rewrite(page, true);
  await open("/page");
  assert.equal(await (await personAt(page)).words(field), "One and two three four");
});

test("a frame that the page writes itself takes marks", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/long");
  const person = await personAt(page);
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.id = "written";
    document.body.prepend(frame);
  });
  const written = page.frameLocator("#written");
  await page.waitForFunction(() =>
    document
      .querySelector("iframe")
      ?.contentDocument?.querySelector("[data-screen-feedback]:popover-open"),
  );
  await page.evaluate(() => {
    const inner = document.querySelector("iframe")?.contentDocument;
    inner?.open();
    inner?.write("<button id=inner>Inner</button>");
    inner?.close();
  });
  await person.press("Point");
  const box = await written.locator("#inner").boundingBox();
  await person.mark((box?.x ?? 0) + 5, (box?.y ?? 0) + 5);
  await person.write("In here");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  const [comment] = (await run(["comments"])).answer.comments;
  assert.match(comment.about, /^#inner, .*in the frame #written$/);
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
  assert.deepEqual(
    [await note.inputValue(), await person.words("About the whole page")],
    ["Mine", "One"],
    "in the frame, in the tool",
  );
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

  await page.keyboard.press("Enter");
  await person.seesNoLonger("Add");
  await page.keyboard.insertText("and too pale");
  assert.equal(await person.words("Comment"), "This is too small and too pale");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Add");
  await page.keyboard.insertText("Make it green");
  assert.equal(await person.words("Reply"), "Make it green");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Add");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await person.sees("Add");
});

test("after the comment on the whole page the next one is typed at once", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Say what you want");
  await person.write("One");
  await page.keyboard.press("Control+Enter");
  await person.write("Two");
  await person.sees("Sent");
  assert.equal(await person.words(field), "Two");
});

test("words that are dictated may come after a click on Send all", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Point");
  await markIn(page, person, "#save");
  await page.keyboard.insertText("Some sort of activity");
  await person.press("Send all");
  await person.sees("Sent");
  await page.keyboard.insertText("indicator");
  assert.equal(await person.words("Reply"), "indicator");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Add");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await person.press("Say what you want");
  await page.keyboard.insertText("The whole page");
  await person.press("Send all");
  await page.keyboard.insertText("is slow");
  assert.match(
    (await person.look((root) =>
      [...root.querySelectorAll("textarea")].map(({ value }) => value).join(""),
    )) ?? "",
    /is slow$/,
  );
});

test("words that are dictated may come after Send all by key", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Say what you want");
  await page.keyboard.insertText("The whole page");
  await person.sees("Send all");
  const isAtSend = (): Promise<boolean> =>
    person.look((root) => root.activeElement?.textContent === "Send all");
  for (let steps = 0; steps < 20 && !(await isAtSend()); steps += 1) {
    await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Enter");
  await person.sees("Sent");
  await page.keyboard.insertText("is slow");
  assert.equal(await person.words("Reply"), "is slow");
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
  const { open, run, kill } = await openWholeLoop(cleanUp);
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
  const { open, run, signal } = await openWholeLoop(cleanUp);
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
