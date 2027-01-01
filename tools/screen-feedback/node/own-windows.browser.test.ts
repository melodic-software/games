import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { stageAt } from "./fixtures/callouts.ts";
import type { Loop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser, stageWith } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

const smallRoom = { width: 640, height: 400 };
const longName = "Water the lavender in the long bed by the door before noon";

async function sendOne(page: Page, person: Person, selector: string): Promise<void> {
  await pointAt(page, person, selector);
  await person.write("Wider");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Send now");
}
async function reply(ask: Loop["ask"], status: "in-progress" | "question"): Promise<void> {
  for (const { id } of (await ask({ word: "listen" })).batches) {
    await ask({ word: "ack", batch: id });
  }
  await ask({ word: "reply", replies: [{ comment: "c1", status, text: "How wide?" }] });
}
async function detachConversation(person: Person): Promise<void> {
  await person.press("1");
  await person.press("Detach Conversation");
  await person.seesKey("In the panel");
}

interface Head {
  readonly title: string;
  readonly isCut: boolean;
  readonly under: readonly string[];
}
const headOf = (person: Person): Promise<Head> =>
  person.look((root) => {
    const head = root.querySelector(".editor.own-window > header");
    const title = head?.querySelector("h2");
    const boxesOf = (one: Element): DOMRect[] => {
      const range = document.createRange();
      range.selectNodeContents(one);
      return [...range.getClientRects()];
    };
    const words = [...(head?.querySelectorAll(".name > div > *") ?? [])].flatMap(boxesOf);
    const isOver = (key: DOMRect): boolean =>
      words.some(
        ({ left, top, right, bottom }) =>
          left < key.right && right > key.left && top < key.bottom && bottom > key.top,
      );
    return {
      title: title?.textContent ?? "",
      isCut: title ? title.scrollWidth > title.clientWidth : true,
      under: [...(head?.querySelectorAll<HTMLElement>("button") ?? [])]
        .filter((key) => key.checkVisibility() && isOver(key.getBoundingClientRect()))
        .map((key) => key.ariaLabel ?? ""),
    };
  });
const placeOf = (person: Person): Promise<string> =>
  person.look((root) => {
    const window = root.querySelector(".editor.own-window");
    const { x = 0, y = 0 } = window?.getBoundingClientRect() ?? {};
    return `${Math.round(x)},${Math.round(y)}`;
  });

type Name = "panel" | "files" | "conversation";
interface Reach {
  readonly covered: readonly string[];
  readonly gripAt?: { readonly x: number; readonly y: number };
}
const reachOf = (person: Person, name: Name): Promise<Reach> =>
  person.look((root, wanted) => {
    const selectors = { panel: ".desk", files: ".files-window", conversation: ".editor" };
    const window = root.querySelector(selectors[wanted]);
    const isHit = (one: Element, x: number, y: number): boolean => {
      const front = root.elementFromPoint(x, y);
      return front !== null && (one.contains(front) || front.contains(one));
    };
    const {
      left = 0,
      top = 0,
      width = 0,
      height = 0,
    } = window?.querySelector(".grip")?.getBoundingClientRect() ?? {};
    const y = top + height / 2;
    const free = Array.from({ length: Math.floor(width) }, (_, at) => left + at).filter(
      (x) => window && root.elementFromPoint(x, y)?.closest(".grip") && isHit(window, x, y),
    );
    const middle = free[Math.floor(free.length / 2)];
    return {
      covered: [...(window?.querySelectorAll<HTMLElement>("button") ?? [])]
        .filter((key) => key.checkVisibility())
        .filter((key) => {
          const box = key.getBoundingClientRect();
          return !isHit(key, box.left + box.width / 2, box.top + box.height / 2);
        })
        .map((key) => key.ariaLabel ?? key.textContent),
      ...(middle !== undefined && free.length >= 24 && { gripAt: { x: middle, y } }),
    };
  }, name);
async function bringToFront(page: Page, person: Person, name: Name): Promise<void> {
  const { gripAt } = await reachOf(person, name);
  assert.ok(gripAt, `the head of ${name} can be pressed`);
  await page.mouse.click(gripAt.x, gripAt.y);
  const { covered } = await reachOf(person, name);
  assert.deepEqual(covered, [], `${name} comes to the front`);
}

suite("windows of their own", { concurrency: 4 }, () => {
  test("the whole title and the state stand beside the keys", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const body = `<h1>Beds</h1><button id="bed">${longName}</button>`;
    const { page, person, ask } = await stageWith(cleanUp, body, 1280);
    await sendOne(page, person, "#bed");
    await reply(ask, "in-progress");
    await person.sees("How wide?");
    await detachConversation(person);
    await person.sees("In progress");
    const { title, isCut, under } = await headOf(person);
    assert.ok(longName.startsWith(title.replace("…", "")), title);
    assert.deepEqual({ isCut, under }, { isCut: false, under: [] });
  });

  test("a conversation stands where it stood before the page loaded again", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageAt(cleanUp, "/page");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await sendOne(page, person, "#save");
    await reply(ask, "question");
    await person.sees("How wide?");
    await detachConversation(person);
    await person.seesKey("Close");
    const before = await placeOf(person);
    await page.reload();
    const again = await personAt(page);
    await again.seesKey("In the panel");
    assert.equal(await valueAtLast(() => placeOf(again), before), before);
  });

  test(
    "in a small room each head can be pressed, and brings its window to the front",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageAt(cleanUp, "/page", smallRoom);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await sendOne(page, person, "#save");
      await reply(ask, "question");
      await person.sees("How wide?");
      await person.press("Files");
      await person.press("Detach Files");
      await person.seesKey("In the panel");
      for (const name of ["panel", "files"] as const) {
        assert.deepEqual((await reachOf(person, name)).covered, [], `nothing covers ${name}`);
      }
      await detachConversation(person);
      for (const name of ["files", "panel", "conversation"] as const) {
        await bringToFront(page, person, name);
      }
      await page.reload();
      const again = await personAt(page);
      await again.sees("How wide?");
      await again.seesKey("Close");
      for (const name of ["panel", "files", "conversation"] as const) {
        await bringToFront(page, again, name);
      }
    },
  );
});
