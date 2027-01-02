import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Seat {
  readonly page: Page;
  readonly person: Person;
}
interface Entry {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
}
const levels = (...titles: readonly string[]): Entry[] =>
  titles.map((title, at) => ({ id: `level-${at + 1}`, title }));
const different = levels("One", "Two", "Three", "Four");
const equal = levels("Level", "Level", "Level", "Level");
const pressed = "level-2";

const offer = (page: Page, entries: readonly Entry[]): Promise<void> =>
  page.evaluate((all) => {
    const asked: string[] = [];
    let heard = (): void => undefined;
    const world = { entries: all, asked, changed: () => heard() };
    const actions = [{ id: "load", title: "Load" }];
    const lists = {
      read: () => [
        {
          id: "levels",
          title: "Levels",
          entries: world.entries.map((one) => ({ ...one, actions })),
        },
      ],
      act(_list: string, entry: string): Promise<void> {
        asked.push(entry);
        return entry.startsWith("refused")
          ? Promise.reject(new Error("Somebody else plays it now. Try it again after the round."))
          : Promise.resolve();
      },
    };
    const subscribe = (changed: () => void): (() => void) => {
      heard = changed;
      return () => undefined;
    };
    Object.assign(globalThis, { world, screenFeedback: { lists, subscribe } });
  }, entries);
const change = (page: Page, entries: readonly Entry[]): Promise<void> =>
  page.evaluate((next) => {
    const world = Reflect.get(globalThis, "world");
    world.entries = next;
    world.changed();
  }, entries);
const askedOf = (page: Page): Promise<string[]> =>
  page.evaluate(() => Reflect.get(globalThis, "world").asked);
const shownBy = (person: Person): Promise<string[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".page-lists .entry-text > span")].map(
      ({ textContent }) => textContent,
    ),
  );
const keyAt = (person: Person, at: number): Promise<{ x: number; y: number }> =>
  person.look((root, index) => {
    const key = root.querySelectorAll(".page-lists button")[index];
    const { left, top, width, height } = key?.getBoundingClientRect() ?? new DOMRect();
    return { x: left + width / 2, y: top + height / 2 };
  }, at);
const focusKey = (person: Person, at: number): Promise<void> =>
  person.look((root, index) => {
    root.querySelectorAll<HTMLElement>(".page-lists button")[index]?.focus();
  }, at);

const answersOf = (person: Person) =>
  person.look((root) => {
    const wordsOf = (node: Element | null | undefined): DOMRect => {
      const range = document.createRange();
      range.selectNodeContents(node ?? document.body);
      return range.getBoundingClientRect();
    };
    const all = [...root.querySelectorAll(".page-lists .answer")];
    return all
      .filter(({ textContent }) => textContent !== "")
      .map((answer) => {
        const own = answer.closest("li");
        const words = wordsOf(answer);
        return {
          isAbove: answer.classList.contains("above"),
          toOwn: words.top - wordsOf(own?.querySelector("button")).bottom,
          toNext: wordsOf(own?.nextElementSibling?.querySelector("span")).top - words.bottom,
        };
      });
  });

const startsOf = (person: Person): Promise<number[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".page-lists :is(h3, .entry-text > *:not(:empty))")].map(
      (one) => one.getBoundingClientRect().x,
    ),
  );
const rowsOf = (person: Person) =>
  person.look((root) =>
    [...root.querySelectorAll(".page-lists li")].map((entry) => {
      const boxOf = (one: string): DOMRect => {
        const range = document.createRange();
        range.selectNodeContents(entry.querySelector(one) ?? document.body);
        return range.getBoundingClientRect();
      };
      const [title, text, key] = [boxOf("span"), boxOf(".entry-text"), boxOf("button")];
      const ends = entry.querySelector(".keys")?.getBoundingClientRect().right ?? 0;
      const isLastLine = Math.abs(key.bottom - text.bottom) < 6;
      return {
        isBeside: title.right < key.left && (Math.abs(key.bottom - title.bottom) < 6 || isLastLine),
        isAtEnd: Math.abs(ends - entry.getBoundingClientRect().right) < 1,
        isApart: key.top >= text.bottom || text.right < key.left,
      };
    }),
  );

type Hold = (seat: Seat, whileDown: () => Promise<void>) => Promise<void>;
const byMouse: Hold = async ({ page, person }, whileDown) => {
  const { x, y } = await keyAt(person, 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await whileDown();
  await page.mouse.up();
};
const byKeyboard: Hold = async ({ page, person }, whileDown) => {
  await focusKey(person, 1);
  await page.keyboard.down("Space");
  await whileDown();
  await page.keyboard.up("Space");
};
const byTouch: Hold = async ({ page, person }, whileDown) => {
  const driver = await page.context().newCDPSession(page);
  const point = await keyAt(person, 1);
  await driver.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await whileDown();
  await driver.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};

type Redraw = (entries: readonly Entry[]) => Entry[];
const without =
  (gone: string): Redraw =>
  (entries) =>
    entries.filter(({ id }) => id !== gone);
const redraws: readonly (readonly [string, Redraw, readonly string[]])[] = [
  ["other words", (all) => all.map((one) => ({ ...one, description: "Played once" })), [pressed]],
  ["another title", (all) => all.map((one) => ({ ...one, title: `${one.title}.` })), [pressed]],
  ["a new first entry", (all) => [{ id: "new", title: "New" }, ...all], [pressed]],
  ["the entry above gone", without("level-1"), [pressed]],
  ["the entry below gone", without("level-3"), [pressed]],
  ["another order", (all) => all.toReversed(), [pressed]],
  ["the pressed entry gone", without(pressed), []],
];

const sizes = [
  ["on a screen", { width: 1280, height: 800 }],
  ["at a zoom of 200 %", { width: 640, height: 400 }],
  ["on a phone", { width: 390, height: 844 }],
] as const;

for (const kind of kinds) {
  suite(`a list of the page in ${kind}`, { skip: whyNot(kind) }, () => {
    async function openPage(cleanUp: AsyncDisposableStack): Promise<Seat> {
      const { url } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await person.sees("Offline");
      return { page, person };
    }
    async function onList(
      { page, person }: Seat,
      entries: readonly Entry[],
      use: () => Promise<void>,
    ): Promise<void> {
      await offer(page, entries);
      await person.press("Page actions");
      try {
        await use();
      } finally {
        await person.press("Page actions");
      }
    }

    for (const [way, hold] of [
      ["mouse", byMouse],
      ["keyboard", byKeyboard],
      ...(kind === "chromium" ? [["touch", byTouch] as const] : []),
    ] as const) {
      test(`redrawn while a key is held by ${way}, the press reaches its entry`, async (t) => {
        await using cleanUp = new AsyncDisposableStack();
        const seat = await openPage(cleanUp);
        const { page, person } = seat;
        for (const [names, before] of [
          ["different names", different],
          ["equal names", equal],
        ] as const) {
          for (const [what, redraw, asked] of redraws) {
            await t.test(`${what}, ${names}`, () =>
              onList(seat, before, async () => {
                const after = redraw(before);
                await hold(seat, async () => {
                  await page.waitForTimeout(50);
                  await change(page, after);
                  await page.waitForTimeout(100);
                });
                await valueAtLast(
                  () => shownBy(person),
                  after.map(({ title }) => title),
                );
                await page.waitForTimeout(100);
                assert.deepEqual(await askedOf(page), asked);
              }),
            );
          }
        }
      });
    }

    for (const [where, release] of [
      ["beside the list", { x: 300, y: 300 }],
      ["outside the window", { x: -40, y: -40 }],
    ] as const) {
      test(`a press let go ${where} does nothing, and the list goes on`, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const seat = await openPage(cleanUp);
        const { page, person } = seat;
        await onList(seat, different, async () => {
          const { x, y } = await keyAt(person, 1);
          await page.mouse.move(x, y);
          await page.mouse.down();
          await change(page, levels("Held"));
          await page.mouse.move(release.x, release.y, { steps: 4 });
          await page.mouse.up();
          await valueAtLast(() => shownBy(person), ["Held"]);
          await change(page, levels("Later"));
          await valueAtLast(() => shownBy(person), ["Later"]);
          assert.deepEqual(await askedOf(page), []);
        });
      });
    }

    test("a press that the browser cancels does nothing, and the list goes on", async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const seat = await openPage(cleanUp);
      const { page, person } = seat;
      const many = levels(...Array.from({ length: 30 }, (_, at) => `Level ${at + 1}`));
      const goesOn = async (): Promise<void> => {
        await valueAtLast(() => shownBy(person), ["Held"]);
        await change(page, levels("Later"));
        await valueAtLast(() => shownBy(person), ["Later"]);
        assert.deepEqual(await askedOf(page), []);
      };
      await t.test("told by an event", () =>
        onList(seat, many, async () => {
          const { x, y } = await keyAt(person, 1);
          await page.mouse.move(x, y);
          await page.mouse.down();
          await change(page, levels("Held"));
          await person.look((root) => {
            const key = root.querySelectorAll(".page-lists button")[1];
            key?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
          });
          await goesOn();
          await page.mouse.up();
        }),
      );
      if (kind !== "chromium") {
        return;
      }
      await t.test("a touch that turns into scrolling", () =>
        onList(seat, many, async () => {
          const driver = await page.context().newCDPSession(page);
          const { x, y } = await keyAt(person, 4);
          const touch = (type: string, touchPoints: readonly { x: number; y: number }[]) =>
            driver.send("Input.dispatchTouchEvent", { type, touchPoints } as never);
          await person.look((root) => {
            root.addEventListener("pointercancel", () =>
              Reflect.set(globalThis, "cancelled", true),
            );
          });
          await touch("touchStart", [{ x, y }]);
          await change(page, levels("Held"));
          for (const far of [20, 40, 60, 80]) {
            await touch("touchMove", [{ x, y: y - far }]);
          }
          await valueAtLast(() => page.evaluate(() => Reflect.get(globalThis, "cancelled")), true);
          await goesOn();
          await touch("touchEnd", []);
        }),
      );
    });

    test("a redraw keeps the keys and the focus", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const seat = await openPage(cleanUp);
      const { page, person } = seat;
      await onList(seat, equal, async () => {
        await focusKey(person, 1);
        await person.look((root) => Reflect.set(globalThis, "focusedKey", root.activeElement));
        for (const [what, redraw, asked] of redraws.filter(([, , all]) => all.length > 0)) {
          const after = redraw(equal);
          await change(page, after);
          await valueAtLast(
            () => shownBy(person),
            after.map(({ title }) => title),
          );
          const isSame = await person.look(
            (root) => root.activeElement === Reflect.get(globalThis, "focusedKey"),
          );
          assert.equal(isSame, true, `${what}: ${asked}`);
          await change(page, equal);
        }
      });
    });

    test("entries with the same id all stand in the list", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const seat = await openPage(cleanUp);
      const twins = equal.map((one) => ({ ...one, id: "twin" }));
      await onList(seat, twins, async () => {
        assert.equal((await shownBy(seat.person)).length, twins.length);
      });
    });

    test("the ring of the first entry leaves the heading free", async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const seat = await openPage(cleanUp);
      const { page, person } = seat;
      for (const [where, size] of sizes) {
        await t.test(where, async () => {
          await page.setViewportSize(size);
          await onList(seat, levels("One", "Two"), async () => {
            await page.keyboard.press("Tab");
            await focusKey(person, 1);
            await change(page, levels("One"));
            await valueAtLast(
              () => person.look(({ activeElement }) => activeElement?.matches("li:focus-visible")),
              true,
            );
            const free = await person.look((root) => {
              const heading = root.querySelector(".page-lists h3");
              const first = root.querySelector(".page-lists li");
              if (!(heading && first)) {
                return Number.NaN;
              }
              const { outlineOffset, outlineWidth } = getComputedStyle(first);
              const ring = Number.parseFloat(outlineOffset) + Number.parseFloat(outlineWidth);
              const { bottom } = heading.getBoundingClientRect();
              return first.getBoundingClientRect().top - ring - bottom;
            });
            assert.ok(free >= 0, `${free} px between heading and ring`);
          });
        });
      }
    });

    test("the keys stand in the row of the title if they fit, else below the text", async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const seat = await openPage(cleanUp);
      const { page, person } = seat;
      const long = "Every word of this takes its own room, ".repeat(3);
      const entries: readonly (Entry & { readonly isBeside: boolean })[] = [
        { id: "short", title: "Dawn", isBeside: true },
        { id: "described", title: "Noon", description: long, isBeside: true },
        { id: "long", title: long, isBeside: false },
        { id: "both", title: long, description: long, isBeside: false },
      ];
      for (const [where, size] of sizes) {
        await t.test(where, async () => {
          await page.setViewportSize(size);
          await onList(seat, entries, async () => {
            assert.deepEqual(
              await rowsOf(person),
              entries.map(({ isBeside }) => ({ isBeside, isAtEnd: true, isApart: true })),
            );
            const starts = new Set(await startsOf(person));
            assert.equal(starts.size, 1, `one left edge: ${[...starts].join()}`);
          });
        });
      }
    });

    test("the keys keep their place while one is held and when it is answered", async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const seat = await openPage(cleanUp);
      const { page, person } = seat;
      const longer = (one: Entry): Entry => ({
        ...one,
        title: `${one.title} ${"and on ".repeat(20)}`,
      });
      const entries = levels("One", "Two", "Three");
      await t.test("held", () =>
        onList(seat, entries, async () => {
          const before = await keyAt(person, 1);
          await page.mouse.move(before.x, before.y);
          await page.mouse.down();
          await change(page, entries.map(longer));
          await page.waitForTimeout(100);
          assert.deepEqual(await keyAt(person, 1), before);
          await page.mouse.up();
          await valueAtLast(
            async () => (await rowsOf(person)).map(({ isBeside }) => isBeside),
            [false, false, false],
          );
          assert.deepEqual(await askedOf(page), [pressed]);
        }),
      );
      const many = Array.from({ length: 30 }, (_, at) => ({
        id: `refused-${at + 1}`,
        title: `Level ${at + 1}.`,
      }));
      await t.test("answered", () =>
        onList(seat, many, async () => {
          for (const at of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
            await person.press(`Load: Level ${at}.`);
            await valueAtLast(async () => (await answersOf(person)).length, at);
          }
          const answers = await answersOf(person);
          assert.ok(answers.some(({ isAbove }) => isAbove));
          assert.ok(answers.some(({ isAbove }) => !isAbove));
          assert.ok((await rowsOf(person)).every(({ isBeside, isApart }) => isBeside && isApart));
        }),
      );
    });

    test("an answer below its keys stands nearer to them than to the next entry", async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const seat = await openPage(cleanUp);
      const { page, person } = seat;
      const entries = Array.from({ length: 12 }, (_, at) => ({
        id: `refused-${at + 1}`,
        title: `Level ${at + 1}.`,
      }));
      for (const [where, size] of sizes) {
        await t.test(where, async () => {
          await page.setViewportSize(size);
          await onList(seat, entries, async () => {
            for (const at of [1, 2, 3, 4, 5, 6]) {
              await person.press(`Load: Level ${at}.`);
              await valueAtLast(async () => (await askedOf(page)).length, at);
              await valueAtLast(async () => (await answersOf(person)).length, at);
            }
            const below = (await answersOf(person)).filter(({ isAbove }) => !isAbove);
            assert.ok(below.length > 0);
            for (const { toOwn, toNext } of below) {
              assert.ok(toNext >= 2 * toOwn, `${toOwn} px to its keys, ${toNext} px to the next`);
            }
          });
        });
      }
    });
  });
}
