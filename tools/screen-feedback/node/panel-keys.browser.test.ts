import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { faultsIn } from "./fixtures/faults.ts";
import type { Person } from "./fixtures/person.ts";
import { cards, inBrowser, middle, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const placesOfKeys = (person: Person): Promise<(readonly [string | null, number])[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".desk > :is(header, footer) button")]
      .filter((key) => key.checkVisibility())
      .map((key) => {
        const changing = [
          [".tool-group > .tool", "the last shape"],
          [".open-drafts", "the number"],
        ] as const;
        const [, name] = changing.find(([selector]) => key.matches(selector)) ?? [];
        return [
          name ?? key.ariaLabel ?? key.textContent,
          Math.round(key.getBoundingClientRect().x),
        ] as const;
      }),
  );
const isRingWhole = (person: Person): Promise<boolean> =>
  person.look((root) => {
    const key = root.activeElement;
    if (!key) {
      return false;
    }
    const { outlineWidth, outlineOffset, outlineStyle } = getComputedStyle(key);
    const ring = Number.parseFloat(outlineWidth) + Number.parseFloat(outlineOffset);
    const own = key.getBoundingClientRect();
    let isWhole = outlineStyle === "solid";
    for (let at = key.parentElement; at; at = at.parentElement) {
      const { left, right } = at.getBoundingClientRect();
      const isCut = own.left - ring < left - 0.5 || own.right + ring > right + 0.5;
      isWhole &&= getComputedStyle(at).overflowX === "visible" || !isCut;
    }
    return isWhole;
  });

suite("keys of the panel", { concurrency: 3 }, () => {
  test(
    "a comment that is opened from the list takes the words, and Escape closes it",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards);
      const { keyboard, mouse } = page;
      const north = await middle(page, "#north");
      await useTool(page, person, "Point");
      await person.mark(north.x, north.y);
      await person.write("Wider");
      await keyboard.press("Enter");
      await person.seesNoLonger("Send now");
      await keyboard.press("Escape");
      await person.isOff("Point");
      let words = "Wider";
      for (const clicks of [1, 2]) {
        const listed = await person.look((root) => {
          const { x, y } = root.querySelector(".thread")?.getBoundingClientRect() ?? new DOMRect();
          return { x: x + 40, y: y + 10 };
        });
        await mouse.click(listed.x, listed.y, { clickCount: clicks, delay: 5 });
        await person.sees("Send now");
        await person.write("!");
        words += "!";
        assert.equal(await valueAtLast(() => person.words("Comment"), words), words);
        await person.goToKey("Close");
        await keyboard.press("Escape");
        await person.seesNoLonger("Send now");
      }
    },
  );

  test("the ring around each key can be seen whole", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    const { keyboard } = page;
    const north = await middle(page, "#north");
    await useTool(page, person, "Point");
    await person.mark(north.x, north.y);
    await person.write("Wider");
    await keyboard.press("Enter");
    await person.seesNoLonger("Send now");
    await person.goToKey("Settings");
    const seen = new Set<string>();
    for (let name = ""; !seen.has(name) && seen.size < 30; name = await person.focused()) {
      seen.add(name);
      await keyboard.press("Tab");
      if ((await person.focused()) !== "") {
        assert.ok(await isRingWhole(person), await person.focused());
      }
    }
    assert.ok(
      [...seen].some((name) => name.startsWith("1")),
      "the row was reached",
    );
  });

  test("the tools are one stop for Tab, and arrows go through them", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    const { keyboard } = page;
    await person.goToKey("Collapse");
    const stops: string[] = [];
    for (let name = ""; !name.startsWith("Point"); name = stops.at(-1) ?? "Point") {
      await keyboard.press("Tab");
      stops.push(await person.focused());
    }
    await keyboard.press("ArrowRight");
    assert.equal(await person.focused(), "Rectangle");
    await keyboard.press("ArrowRight");
    assert.equal(await person.focused(), "More shapes");
    await keyboard.press("End");
    assert.equal(await person.focused(), "Whole page");
    await keyboard.press("ArrowRight");
    assert.equal(await person.focused(), "Point");
    await keyboard.press("Tab");
    assert.equal(await person.focused(), "", "nothing can be sent, so the page follows");
    await keyboard.press("Shift+Tab");
    assert.equal(await person.focused(), "Point");
  });

  test("a press that ends on another key presses none", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    const [settings, collapse] = await person.look((root) =>
      ["Settings", "Collapse"].map((name) => {
        const key = root.querySelector(`button[aria-label="${name}"]`);
        const { x, y } = key?.getBoundingClientRect() ?? new DOMRect();
        return { x: x + 8, y: y + 8 };
      }),
    );
    assert.ok(settings && collapse);
    await page.mouse.move(settings.x, settings.y);
    await page.mouse.down();
    await page.mouse.move(collapse.x, collapse.y);
    await page.mouse.up();
    await person.press("Settings");
    await person.sees("Shortcut");
  });

  test("the keys keep their places, whatever can be done", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await stageWith(cleanUp, cards);
    const atStart = await placesOfKeys(person);
    const south = await middle(page, "#south");
    await useTool(page, person, "Ellipse");
    await byMouse(page, [north(south), { x: south.x + 90, y: south.y + 20 }], nowhere);
    await person.sees("Add");
    assert.deepEqual(await placesOfKeys(person), atStart, "while writing");
    await person.write("Wider");
    await person.press("Clear marks");
    await person.sees("The whole page");
    assert.deepEqual(await placesOfKeys(person), atStart, "after all marks are gone");
    await person.press("Undo");
    await person.sees("An ellipse on");
    await person.press("Add");
    await person.seesNoLonger("Send now");
    assert.deepEqual(await placesOfKeys(person), atStart, "with a comment");
  });

  test(
    "a number is whole at the edge of the window, and beside the editor",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await stageWith(cleanUp, cards);
      for (const [x, y] of [
        [3, 3],
        [700, 300],
        [1100, 60],
      ] as const) {
        await useTool(page, person, "Ellipse");
        await byMouse(
          page,
          [
            { x, y },
            { x: x + 150, y: y + 60 },
          ],
          nowhere,
        );
        await person.sees("Add");
        await person.write("Here");
        await page.keyboard.press("Shift+Enter");
        assert.deepEqual(await valueAtLast(() => person.look(faultsIn), []), [], `${x}, ${y}`);
        await person.press("Add");
        await person.seesNoLonger("Send now");
        assert.deepEqual(
          await valueAtLast(() => person.look(faultsIn), []),
          [],
          `${x}, ${y}, added`,
        );
      }
    },
  );

  test("a question is answered in its conversation", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards);
    const { x, y } = await middle(page, "#north");
    await useTool(page, person, "Point");
    await person.mark(x, y);
    await person.write("Greener");
    await page.keyboard.press("Control+Enter");
    const [{ id }] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: id });
    await ask({
      word: "reply",
      replies: [{ comment: "c1", status: "question", text: "How green?" }],
    });
    await person.press("1");
    await person.write("Like the logo");
    await page.keyboard.press("Control+Enter");
    const [{ comments }] = (await ask({ word: "listen" })).batches;
    assert.equal(comments[0].reply, "Like the logo");
  });
});
function north({ x, y }: { readonly x: number; readonly y: number }) {
  return { x: x - 90, y: y - 20 };
}
