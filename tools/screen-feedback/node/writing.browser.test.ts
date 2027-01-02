import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { newIdAlsoOnPlainHttp, newReply } from "../core/annotation.ts";
import type { LogEvent } from "../core/generated/feedback-log.ts";
import { limits } from "../core/limits.ts";
import { withText } from "../core/text.ts";
import { type Loop, openLoop, openWholeLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { heardBy } from "./fixtures/places.ts";
import { pressInSettings, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { readLog, writeLog } from "./log-file.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };
const field = "Comment";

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
  await person.press("Whole page");
  await person.write("For the tool");
  assert.equal(await person.words(field), "For the tool");
  assert.equal(await page.inputValue("#why"), "");
});

test("a page that takes the focus does not get the next words", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/dialog");
  const person = await personAt(page);
  await person.press("Whole page");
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

test("of two dialogs the tool stands in the one that opened last", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await stageWith(
    cleanUp,
    '<dialog id="upper">Upper</dialog><dialog id="lower">Lower</dialog>',
  );
  const holder = (): Promise<string | undefined> =>
    page.evaluate(() => document.querySelector('[data-screen-feedback="tool"]')?.parentElement?.id);
  await page.evaluate(() => {
    for (const id of ["lower", "upper"]) {
      document.querySelector<HTMLDialogElement>(`#${id}`)?.showModal();
    }
  });
  assert.equal(await valueAtLast(holder, "upper"), "upper");
  await person.press("Whole page");
  await person.write("One");
  await page.evaluate(() => document.querySelector<HTMLDialogElement>("#upper")?.close());
  assert.equal(await valueAtLast(holder, "lower"), "lower");
  assert.equal(await person.words(field), "One");
});

test("a popover of the page does not lie over the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Whole page");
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
  await (await personAt(page)).press("Whole page");
  await page.keyboard.type("One");
  const isBackAtOnce = await page.evaluate(async () => {
    const { documentElement: old } = document;
    const next = old.cloneNode(true) as Element;
    next.querySelector("[data-screen-feedback]")?.remove();
    old.replaceWith(next);
    await Promise.resolve();
    return document.activeElement?.matches("[data-screen-feedback]:popover-open");
  });
  assert.equal(isBackAtOnce, true, "no key reaches the page before the tool has the focus again");
  await page.keyboard.type(" and");
  assert.equal(await (await personAt(page)).words(field), "One and");
  const isTyping = (one: string): boolean => /^(key|beforeinput|input)/.test(one);
  assert.deepEqual((await heardBy(page)).filter(isTyping), []);
  assert.equal((await run(["comments"])).answer.limit, undefined);

  for (const isClosed of [true, false]) {
    await rewrite(page, isClosed);
    await page.waitForSelector("[data-screen-feedback]");
    await (await personAt(page)).sees("Offline");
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
  await person.press("Whole page");
  await person.write("One");
  const note = page.frameLocator("iframe").locator("#note");
  const isReached = async (): Promise<boolean> => {
    await note.hover();
    return note.evaluate((field) => field.matches(":hover"));
  };
  assert.equal(await valueAtLast(isReached, true), true, "the pointer reaches the frame");
  await note.click();
  await page.keyboard.type("Mine");
  assert.deepEqual(
    [await note.inputValue(), await person.words("Comment")],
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
  await person.sees("Sent");
  await page.keyboard.insertText("Make it green");
  assert.equal(await person.words("Reply"), "Make it green");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Add");
  await page.keyboard.press("Alt+Shift+KeyF");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await person.sees("Add");
});

test("after a comment on the whole page one press begins the next one", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Whole page");
  await person.write("One");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  await person.press("Whole page");
  await person.write("Two");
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

  await person.press("Whole page");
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
  await person.press("Whole page");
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
  await person.seesKey("Send all");
  assert.equal(await isHeld(), true);

  await kill();
  await person.write(" and after");
  await page.keyboard.press("Enter");
  await person.sees("Not saved yet");
  await person.sees("Disconnected");
  assert.equal(await person.words("Comment"), "Before and after");
  assert.equal(await isHeld(), false);
  await page.click("h1");
  await page.keyboard.press("s");
  const heard = await heardBy(page);
  assert.ok(heard.includes("click h1") && heard.includes("keydown s"), "the page is free");

  await open("/page");
  await person.seesNoLonger("Not saved yet");
  assert.equal(await person.words("Comment"), "Before and after");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Add");
  const [{ comments }] = (await run(["listen"])).answer.batches;
  assert.deepEqual(
    comments.map((one: { text: string }) => one.text),
    ["Before and after"],
  );
  assert.equal(await isHeld(), false);
});

test("a program that slept keeps what was written meanwhile", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, signal } = await openWholeLoop(cleanUp);
  const person = await personAt(await open("/page"));
  await person.press("Whole page");
  signal("SIGSTOP");
  cleanUp.defer(() => signal("SIGCONT"));
  await person.write("Good morning");
  await person.sees("Not saved yet");
  signal("SIGCONT");
  await person.seesNoLonger("Not saved yet");
  await person.press("Send all");
  await person.sees("Sent");
  assert.equal((await run(["comments"])).answer.comments[0].text, "Good morning");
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
    await person.press("Whole page");
    await page.keyboard.insertText(words);
    await page.keyboard.press("Enter");
    await person.sees("Draft");
  }
  await person.press("Send all");
  await person.sees("Comment 2 is too long.");
  const { answer } = await run(["comments"]);
  assert.deepEqual([answer.comments.length, answer.draftCount], [1, 1], "the other one is sent");
});

async function sendFirst(loop: Loop, page: Page): Promise<Person> {
  const person = await personAt(page);
  await person.press("Whole page");
  await person.write("Too small");
  await page.keyboard.press("Control+Enter");
  const { answer } = await loop.run(["listen"]);
  await loop.run(["ack", answer.batches[0].id]);
  return person;
}

async function secondWindow(page: Page): Promise<{ popup: Page; other: Person }> {
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.evaluate(() => void window.open(location.href)),
  ]);
  await popup.waitForSelector("[data-screen-feedback]");
  return { popup, other: await personAt(popup) };
}

test(
  "two windows see each other's words, and what one clears does not come back",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const loop = await openLoop(cleanUp);
    const page = await loop.open("/page");
    const person = await sendFirst(loop, page);
    const { popup, other } = await secondWindow(page);
    async function clear(): Promise<void> {
      await page.bringToFront();
      await pressInSettings(person, "Clear history");
      await person.press("Delete");
      await person.seesNoKey("Clear history");
      await popup.bringToFront();
    }
    await other.press("1");
    await page.bringToFront();
    await person.press("1");
    await person.write("From here");
    await popup.bringToFront();
    await other.sees("From here");
    await other.write("From there");
    await page.bringToFront();
    await person.sees("From there");
    await page.keyboard.press("Escape");
    await clear();
    await other.seesNoLonger("Add");
    assert.equal((await loop.ask({ word: "comments" })).draftCount, 0);

    await other.press("Whole page");
    await other.write("Slow");
    await popup.keyboard.press("Control+Enter");
    await other.sees("Sent");
    await other.press("2");
    await other.press('Edit "Slow"');
    assert.equal(await other.words(field), "Slow");
    await clear();
    await other.isEmpty(field);
    assert.equal((await loop.ask({ word: "comments" })).draftCount, 0);
  },
);

test(
  "a reply whose comment is gone can become a comment, and holds up no other",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const loop = await openLoop(cleanUp, [
      withText(newReply(newIdAlsoOnPlainHttp()), "Half a reply"),
    ]);
    const page = await loop.open("/page");
    const person = await personAt(page);
    await person.sees('"Half a reply"');
    await person.press("Whole page");
    await person.write("Another one");
    await person.press("Send all");
    await person.seesAllSent();
    const wordsNow = async (): Promise<string[]> =>
      (await loop.run(["comments"])).answer.comments.map(({ text }: { text: string }) => text);
    assert.deepEqual(await wordsNow(), ["Another one"]);

    await person.press("New comment");
    await person.seesNoLonger("is gone");
    assert.equal(await person.words(field), "Half a reply");
    await page.keyboard.press("Control+Enter");
    await person.seesAllSent();
    assert.deepEqual(await wordsNow(), ["Another one", "Half a reply"]);
  },
);

test("a comment that is withdrawn takes no reply", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  const person = await sendFirst(loop, page);
  await person.press("1");
  await person.write("Twice");
  await page.keyboard.press("Escape");
  await person.sees("Draft");
  const [before, after] = ["before", "after"].map((name) => join(loop.folder, name));
  assert.ok(before && after);
  await loop.ask({ word: "export", output: before });
  const events = readLog(before);
  const [first] = events;
  assert.ok(first?.type === "sent");
  const { batch } = first;
  const [item] = batch.first.items;
  const created = new Date().toISOString();
  const withdrawal = {
    ...batch.first,
    items: [{ ...item, modified: created, "sf:status": "withdrawn" }],
  };
  writeLog(after, [
    ...events,
    {
      type: "sent",
      batch: { ...batch, id: newIdAlsoOnPlainHttp(), created, first: withdrawal },
    } as LogEvent,
  ]);
  await loop.ask({ word: "import", from: after });

  await person.press("Delete");
  await person.seesNoLonger("Twice");
  await person.press("Resolved");
  await person.sees("Withdrawn");
  await person.press("1");
  await person.seesNoKey("Send now");
  assert.equal((await loop.ask({ word: "comments" })).draftCount, 0);
});

test("with the keyboard alone, the focus never leaves the tool", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  const person = await sendFirst(loop, page);
  const enter = async (key: string, next: string): Promise<void> => {
    await person.goToKey(key);
    await page.keyboard.press("Enter");
    assert.equal(await valueAtLast(person.focused, next), next, `after "${key}"`);
  };
  await enter("Whole page", field);
  await person.write("Slow");
  await page.keyboard.press("Escape");
  await enter("Send all", "Whole page");
  await enter("Show marks", "Show marks");
  await person.isOff("Show marks");
  await enter("Show marks", "Show marks");
  await enter("1", "Reply");
  await page.keyboard.press("Escape");
  const row = (): Promise<string | undefined> =>
    person.look((root) => root.activeElement?.getAttribute("class") ?? undefined);
  assert.equal(await valueAtLast(row, "thread"), "thread", "back where it came from");
  await enter("1", "Reply");
  await person.write("Twice");
  await person.seesNoKey("Withdraw");
  await page.keyboard.press("Control+Enter");
  await enter("1", "Reply");
  await person.goToKey('Withdraw "Twice');
  await loop.ask({ word: "progress", text: "Reading" });
  await person.sees("Reading");
  assert.equal(await person.focused(), 'Withdraw "Twice"');
  await enter('Withdraw "Twice', "Reply");
  await enter('Withdraw "Too small', "Show marks");
  await person.seesNoKey("Send now");

  await enter("Settings", "Settings");
  await enter("Clear history", "Cancel");
  const about = await person.look((root) => {
    const id = root.activeElement?.closest("[aria-describedby]")?.getAttribute("aria-describedby");
    return root.getElementById(id ?? "")?.textContent;
  });
  assert.match(about ?? "", /for good.* not read/);
  await page.keyboard.press("Escape");
  assert.equal(await person.focused(), "Clear history");
  await enter("Clear history", "Cancel");
  await enter("Delete", "Point");
  await person.seesNoLonger("Withdrawn");
});

test("the agent is told when the page hears what is typed", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, site } = await openLoop(cleanUp);
  const first = await open("/page");
  assert.equal((await run(["comments"])).answer.limit, undefined);
  const [popup] = await Promise.all([
    first.waitForEvent("popup"),
    first.evaluate((url) => void window.open(url), `${site}/trap`),
  ]);
  await popup.waitForSelector("[data-screen-feedback]");
  const person = await personAt(popup);
  await person.press("Whole page");
  await person.write("x");
  const isHeard = (await heardBy(popup)).includes("keydown x");
  assert.equal((await run(["comments"])).answer.limit !== undefined, isHeard);
});

test("the next page opens in the tab that was used last", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run, site } = await openLoop(cleanUp);
  const first = await open("/page");
  const [popup] = await Promise.all([
    first.waitForEvent("popup"),
    first.evaluate((url) => void window.open(url), `${site}/long`),
  ]);
  await popup.waitForSelector("[data-screen-feedback]");
  await run(["open", `${site}/next`]);
  assert.deepEqual([first.url(), popup.url()], [`${site}/page`, `${site}/next`]);
});
