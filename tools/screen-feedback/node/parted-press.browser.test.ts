import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { longestDoubleTapMilliseconds } from "../browser/second-tap.ts";
import { openLoop } from "./fixtures/loop.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Seat {
  readonly page: Page;
  readonly person: Person;
}
const count = (person: Person, selector: string): Promise<number> =>
  person.look((root, wanted) => root.querySelectorAll(wanted).length, selector);

async function pressesOn({ page, person }: Seat, selector: string, at: number) {
  const { x, y } = await person.look(
    (root, wanted) => {
      const box = [...root.querySelectorAll(wanted.selector)]
        .at(wanted.at)
        ?.getBoundingClientRect();
      const { left, top, width, height } = box ?? new DOMRect();
      return { x: left + width / 2, y: top + height / 2 };
    },
    { selector, at },
  );
  return async (milliseconds: number): Promise<number> => {
    await page.waitForTimeout(milliseconds);
    await page.mouse.click(x, y);
    await page.waitForTimeout(100);
    return count(person, selector);
  };
}

async function takesOneAway(seat: Seat, selector: string, at: number): Promise<void> {
  const all = await count(seat.person, selector);
  const press = await pressesOn(seat, selector, at);
  await seat.person.look((root) => {
    const times: number[] = [];
    Reflect.set(globalThis, "pressTimes", times);
    root.addEventListener("pointerdown", () => times.push(performance.now()));
  });
  const got = {
    first: await press(0),
    secondOfDoubleClick: await press(50),
    later: await press(longestDoubleTapMilliseconds + 100),
  };
  const [one = 0, two = 0] = await seat.page.evaluate(
    () => Reflect.get(globalThis, "pressTimes") as number[],
  );
  process.stdout.write(`SEEN gap ${Math.round(two - one)} left ${got.secondOfDoubleClick}\n`);
  assert.deepEqual(got, { first: all - 1, secondOfDoubleClick: all - 1, later: all - 2 });
}

const offerLevels = (page: Page, titles: readonly string[]): Promise<void> =>
  page.evaluate((all) => {
    const actions = [{ id: "delete", title: "Delete" }];
    let entries = all.map((title, at) => ({ id: `level-${at + 1}`, title, actions }));
    const lists = {
      read: () => [{ id: "levels", title: "Levels", entries }],
      act(_list: string, entry: string): Promise<void> {
        entries = entries.filter(({ id }) => id !== entry);
        return Promise.resolve();
      },
    };
    Object.assign(globalThis, { screenFeedback: { lists } });
  }, titles);

for (const kind of kinds) {
  suite(`a list of the page in ${kind}`, { skip: whyNot(kind) }, () => {
    async function openList(cleanUp: AsyncDisposableStack, titles: readonly string[]) {
      const { url } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Offline");
      await offerLevels(page, titles);
      await person.press("Page actions");
      return { page, person };
    }

    test("a double click deletes one of several entries with the same title", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openList(cleanUp, ["Level", "Level", "Level"]);
      await takesOneAway({ page, person }, ".page-lists button", -1);
    });

    test("the keyboard goes on from the entry beside the deleted one", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openList(cleanUp, ["Level 1", "Level 2", "Level 3"]);
      const focusedEntry = (): Promise<string | undefined> =>
        person.look(({ activeElement }) =>
          activeElement?.matches(".page-lists li")
            ? activeElement.querySelector("span")?.textContent
            : undefined,
        );
      await person.goToKey("Delete: Level 2");
      for (const beside of ["Level 3", "Level 1"]) {
        await page.keyboard.press("Enter");
        await valueAtLast(focusedEntry, beside);
        const left = await count(person, ".page-lists li");
        await page.keyboard.press("Enter");
        await page.waitForTimeout(100);
        assert.equal(await count(person, ".page-lists li"), left);
        await page.keyboard.press("Tab");
        assert.equal(await person.focused(), `Delete: ${beside}`);
      }
    });
  });
}

test("a double click leaves out one of several files with the same name", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.look((root) => {
    const dataTransfer = new DataTransfer();
    for (const words of ["one", "two", "three"]) {
      dataTransfer.items.add(new File([words], "a"));
    }
    root
      .querySelector(".title")
      ?.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  });
  await valueAtLast(() => count(person, ".editor .writing-drop"), 3);
  await takesOneAway({ page, person }, ".editor .writing-drop", 0);
});

test("a double click removes one of several suggested edits", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/next");
  const person = await personAt(page);
  await page.evaluate(() => {
    document.body.innerHTML = ["One", "Two", "Three"]
      .map((words) => `<button style="display:block;margin:20px">${words}</button>`)
      .join("");
  });
  await person.press("Point");
  for (const [at, words] of ["One", "Two", "Three"].entries()) {
    if (at > 0) {
      await person.press("Mark");
    }
    const box = await page.getByRole("button", { name: words, exact: true }).boundingBox();
    assert.ok(box);
    await person.mark(box.x + 5, box.y + 5);
    await person.press("Suggest edit");
    await valueAtLast(() => count(person, ".suggested-edit"), at + 1);
    await page.keyboard.type(`${words} more`);
  }
  await takesOneAway({ page, person }, ".suggested-edit button", -1);
});
