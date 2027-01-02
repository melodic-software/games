import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { Page } from "playwright-core";

import type { Loop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import type { Point } from "./fixtures/places.ts";
import { cards, comment, inBrowser, middle, openLoopFor, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const seen = (person: Person) =>
  person.look((root) => {
    const [panel, editor] = [
      root.querySelector(".desk"),
      root.querySelector<HTMLElement>(".editor"),
    ];
    const isOpen = editor?.checkVisibility() === true;
    return {
      position: isOpen ? editor.dataset.position : undefined,
      isInside: isOpen && panel?.contains(editor) === true,
      isCollapsed: panel?.matches("[data-collapsed]"),
      seesList: root.querySelector(".thread-list")?.checkVisibility(),
    };
  });
const headOf = (person: Person): Promise<Point> =>
  person.look((root) => {
    const { x = 0, y = 0 } = root.querySelector(".editor .grip")?.getBoundingClientRect() ?? {};
    return { x: x + 20, y: y + 10 };
  });
const keptIn = ({ personFile }: Loop) =>
  JSON.parse(readFileSync(personFile, "utf8")).windows.conversation;

async function openAt(cleanUp: AsyncDisposableStack, width = 1280) {
  const loop = await openLoopFor(width)(cleanUp);
  const page = await loop.open("/next");
  await page.setViewportSize({ width, height: 800 });
  await page.reload();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate((html) => {
    document.body.innerHTML = html;
  }, cards);
  return { loop, page, person: await personAt(page) };
}
async function mark(page: Page, person: Person, selector: string): Promise<void> {
  await useTool(page, person, "Point");
  const { x, y } = await middle(page, selector);
  await person.mark(x, y);
  await person.sees("Send now");
}
const inPanel = { position: "panel", isInside: true, isCollapsed: false, seesList: false };

test("a comment opens in the panel, in the place of the list", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await openAt(cleanUp);
  await mark(page, person, "#north");
  assert.deepEqual(await seen(person), inPanel);
  await person.write("Wider");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  assert.equal((await seen(person)).seesList, true);

  await person.press("Collapse");
  const pin = await person.pinAt("1");
  await page.mouse.click(pin.x, pin.y);
  await person.sees("Send now");
  assert.deepEqual(await seen(person), inPanel, "a small panel opens for it");
  assert.equal(await person.words("Comment"), "Wider");
  await page.keyboard.press("Escape");
  await person.seesNoLonger("Send now");
  assert.equal((await seen(person)).isCollapsed, true, "and is small again");
});

test(
  "pulled out by its head it is a window, and dropped on the panel it goes back",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp);
    await mark(page, person, "#north");
    await person.write("One");
    const { mouse } = page;
    const head = await headOf(person);
    await mouse.move(head.x, head.y);
    await mouse.down();
    await mouse.move(head.x - 200, head.y - 150, { steps: 4 });
    await page.waitForTimeout(300);
    await mouse.move(500, 300, { steps: 4 });
    await mouse.up();
    const out = await seen(person);
    assert.deepEqual([out.position, out.isInside, out.seesList], ["floating", false, true]);
    await page.keyboard.type(" two");
    assert.equal(await person.words("Comment"), "One two", "the person goes on writing");
    assert.equal(keptIn(loop).position, "floating");

    const own = await headOf(person);
    const panel = await person.look((root) => {
      const { x = 0, y = 0 } = root.querySelector(".desk")?.getBoundingClientRect() ?? {};
      return { x: x + 60, y: y + 60 };
    });
    await mouse.move(own.x, own.y);
    await mouse.down();
    await mouse.move(panel.x, panel.y, { steps: 5 });
    await page.waitForTimeout(300);
    await mouse.up();
    assert.deepEqual(await seen(person), inPanel);
    await page.keyboard.type(" three");
    assert.equal(await person.words("Comment"), "One two three");
  },
);

test("without a drag, keys take it out, to a corner and back", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person } = await openAt(cleanUp);
  await mark(page, person, "#north");
  await person.write("One");
  await person.press("Detach Conversation");
  await person.isAt("Comment", await middle(page, "#north"), 700);
  assert.equal((await seen(person)).position, "mark");
  await person.look((root) => root.querySelector<HTMLElement>(".editor .position-key")?.click());
  await person.seesKey("Bottom left");
  const taken = await person.look((root) => {
    const one = root.querySelector<HTMLElement>(".position[aria-disabled=true]");
    return [one?.ariaLabel, one?.title, one?.textContent];
  });
  assert.deepEqual(taken, ["Bottom right", "Taken: Panel", "Panel"]);
  await person.press("Bottom left");
  const position = async (): Promise<unknown> => (await seen(person)).position;
  assert.equal(await valueAtLast(position, "bottom-left"), "bottom-left");
  await page.reload();
  const again = await personAt(page);
  await again.sees("Send now");
  assert.equal((await seen(again)).position, "bottom-left", "it stands there after a reload");
  await again.press("In the panel");
  assert.deepEqual(await seen(again), inPanel);
});

test("a narrow window has one sheet for everything", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { loop, page, person } = await openAt(cleanUp, 390);
  await loop.run(["set", "windows.conversation.position", "mark"]);
  await person.press("Expand");
  await comment(page, person, "#north");
  await mark(page, person, "#south");
  assert.deepEqual(await seen(person), inPanel);
  const heights = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".editor footer .button")].map(
      (key) => key.offsetHeight,
    ),
  );
  assert.deepEqual(heights, [40, 40], "the keys of a sheet are for fingers");
  await person.seesNoKey("Detach Conversation");
});

test(
  "from one conversation to the next as the list stands, and to its place",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openAt(cleanUp);
    for (const one of ["#north", "#south", "h1"]) {
      await comment(page, person, one);
    }
    await person.press("Send all");
    await person.seesAllSent();
    const opened = (): Promise<string | undefined> =>
      person.look((root) => root.querySelector(".editor .number")?.textContent ?? undefined);
    await person.press("1");
    await person.sees("Send now");
    for (const [key, number] of [
      ["Next comment", "2"],
      ["Next comment", "3"],
      ["Next comment", "1"],
      ["Previous comment", "3"],
    ] as const) {
      await person.press(key);
      assert.equal(await valueAtLast(opened, number), number, key);
    }
    await person.press("Show the place");
    assert.equal(await opened(), "3");
  },
);
