import assert from "node:assert/strict";
import { test } from "node:test";

import { offMiddle, signsIn } from "@melodic-software/browser-fixtures/ink.ts";
import type { Page } from "playwright-core";

import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser, middle, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Dots {
  readonly list: boolean;
  readonly page: boolean;
  readonly collapse: boolean;
}
const none: Dots = { list: false, page: false, collapse: false };
const dots = (person: Person): Promise<Dots> =>
  person.look((root) => {
    const isSeen = (selector: string): boolean =>
      [...root.querySelectorAll(selector)].some((one) => one.checkVisibility());
    return {
      list: isSeen(".thread .has-unread"),
      page: isSeen(".pin.has-unread"),
      collapse: isSeen("header .count-badge"),
    };
  });
async function dotsAre(person: Person, wanted: Dots): Promise<void> {
  assert.deepEqual(await valueAtLast(() => dots(person), wanted), wanted);
}

async function sendOne(loop: Loop, page: Page, person: Person): Promise<void> {
  const { x, y } = await middle(page, "#save");
  await useTool(page, person, "Point");
  await person.mark(x, y);
  await person.write("Wider");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Send now");
  const [{ id }] = (await loop.ask({ word: "listen" })).batches;
  await loop.ask({ word: "ack", batch: id });
}
type Status = "in-progress" | "question" | "declined" | "done";
const answer = (loop: Loop, status: Status, text: string): Promise<unknown> =>
  loop.ask({ word: "reply", replies: [{ comment: "c1", status, text }] });

test("a new reply has a dot in every tab until its conversation was seen", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  const person = await personAt(page);
  await sendOne(loop, page, person);
  await answer(loop, "in-progress", "Reading the styles");
  await person.sees("Reading the styles");
  assert.deepEqual(await dots(person), none, "a step of the work is no reply");
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.evaluate((url) => void window.open(url), `${loop.site}/page`),
  ]);
  await popup.waitForSelector("[data-screen-feedback]");
  const other = await personAt(popup);

  await answer(loop, "question", "How wide?");
  for (const one of [person, other]) {
    await dotsAre(one, { list: true, page: true, collapse: false });
  }
  await page.bringToFront();
  const before = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.setViewportSize({ width: 3840, height: 2160 });
  const width = (): Promise<string> =>
    person.look((root) => {
      const dot = root.querySelector(".thread .has-unread") ?? root.host;
      return getComputedStyle(dot, "::before").width;
    });
  const isLarger = async (): Promise<boolean> => Number.parseFloat(await width()) > 15;
  assert.equal(await valueAtLast(isLarger, true), true, "the dot grows with the text");
  await page.setViewportSize(before);
  await person.press("1");
  await person.sees("Send now");
  for (const one of [person, other]) {
    await dotsAre(one, none);
  }
  await page.keyboard.press("Escape");
  await page.reload();
  const again = await personAt(page);
  await again.sees("How wide?");
  assert.deepEqual(await dots(again), none, "what was seen stays seen");
});

test(
  "a small panel says that a reply came, and an open conversation has none",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const loop = await openLoop(cleanUp);
    const page = await loop.open("/page");
    const person = await personAt(page);
    await sendOne(loop, page, person);
    await person.press("1");
    await person.sees("Send now");
    await answer(loop, "question", "How wide?");
    await person.sees("How wide?");
    await person.press("Close");
    await person.sees("How wide?");
    assert.deepEqual(await dots(person), none);

    await person.press("Collapse");
    await answer(loop, "question", "And how high?");
    await dotsAre(person, { list: false, page: true, collapse: true });
    await person.press("Whole page");
    await person.write("Calmer");
    await page.keyboard.press("Control+Enter");
    await person.seesNoLonger("Send now");
    const [{ id }] = (await loop.ask({ word: "listen" })).batches;
    await loop.ask({ word: "ack", batch: id });
    await loop.ask({ word: "reply", replies: [{ comment: "c2", status: "done" }] });
    const key = () =>
      person.look((root) => {
        const badge = root.querySelector("header .count-badge");
        const [ofBadge, ofPanel] = [badge, root.querySelector(".desk")].map((one) =>
          one?.getBoundingClientRect(),
        );
        return {
          name: badge?.closest("button")?.ariaLabel,
          help: badge?.closest("button")?.title || badge?.closest("button")?.ariaDescription,
          count: badge?.textContent,
          isInside:
            ofBadge !== undefined &&
            ofPanel !== undefined &&
            ofBadge.top >= ofPanel.top &&
            ofBadge.right <= ofPanel.right,
        };
      });
    const wanted = { name: "Expand", help: "Unread: 2", count: "2", isInside: true };
    assert.deepEqual(await valueAtLast(key, wanted), wanted);
    await person.press("Expand");
    await dotsAre(person, { list: true, page: true, collapse: false });
  },
);

test("the title of the tab counts the comments with a new reply", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  const person = await personAt(page);
  const titleIs = async (wanted: string): Promise<void> =>
    assert.equal(await valueAtLast(() => page.title(), wanted), wanted);
  await sendOne(loop, page, person);
  await answer(loop, "question", "How wide?");
  await titleIs("(1) Parcels");
  await answer(loop, "question", "And how high?");
  await person.sees("And how high?");
  await titleIs("(1) Parcels");
  await page.evaluate(() => {
    document.title = "Two parcels";
  });
  await titleIs("(1) Two parcels");
  await person.press("1");
  await titleIs("Two parcels");
});

test("a long conversation opens at its newest message and follows it", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  const person = await personAt(page);
  await sendOne(loop, page, person);
  const long = (name: string): string => `${name} ${"and wider ".repeat(60)}`;
  for (const name of ["First", "Second"]) {
    await answer(loop, "question", long(name));
  }
  await person.sees("Second");
  await person.press("1");
  await person.sees("Send now");
  const isAtEnd = (words: string): Promise<boolean> =>
    valueAtLast(async () => {
      const { last, below, hasMore } = await person.look((root) => {
        const talk = root.querySelector(".talk");
        const newest = root.querySelector(".said > li:last-child");
        const { bottom = 0 } = newest?.getBoundingClientRect() ?? {};
        return {
          last: newest?.textContent ?? "",
          below: bottom - (talk?.getBoundingClientRect().bottom ?? 0),
          hasMore: talk ? talk.scrollHeight > talk.clientHeight : false,
        };
      });
      return last.includes(words) && below < 40 && hasMore;
    }, true);
  assert.equal(await isAtEnd("Second"), true);
  await answer(loop, "question", long("Third"));
  assert.equal(await isAtEnd("Third"), true);

  await person.look((root) => root.querySelector(".said > li")?.scrollIntoView());
  await person.press("Edit");
  await person.seesKey("Comment");
  assert.equal(await isAtEnd("Third"), true, "also while the first message is changed");
});

test("with the colors of the system, the dot of a new reply is still seen", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  const person = await personAt(page);
  await sendOne(loop, page, person);
  await answer(loop, "question", "How wide?");
  await dotsAre(person, { list: true, page: true, collapse: false });
  await page.emulateMedia({ forcedColors: "active" });
  const areSeen = await person.look((root) => {
    const colorOf = (one: Element, part?: string): string =>
      getComputedStyle(one, part).backgroundColor;
    const ground = colorOf(root.querySelector(".desk") ?? root.host);
    return [".thread .has-unread", ".pin.has-unread"].map(
      (selector) => colorOf(root.querySelector(selector) ?? root.host, "::before") !== ground,
    );
  });
  assert.deepEqual(areSeen, [true, true]);
});

test("no status moves the number of a comment in its circle", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  const person = await personAt(page);
  await sendOne(loop, page, person);
  await person.press("All");
  for (const status of ["in-progress", "question", "declined", "done"] as const) {
    await answer(loop, status, `Now ${status}`);
    await person.sees(`Now ${status}`);
    await page.waitForTimeout(300);
    const numbers = (await person.look(signsIn)).filter(({ name }) =>
      /^1,badge.*number/.test(name),
    );
    assert.ok(numbers.length > 0, status);
    assert.deepEqual(await offMiddle(page, numbers), [], status);
  }
});
