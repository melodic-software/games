import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import {
  ballAtFirst,
  beginOnBall,
  colors,
  gameNow,
  keepCornerClear,
  moveBallTo,
  startGame,
  tellTool,
} from "./fixtures/canvas-game.ts";
import { goodTag, serveHosted } from "./fixtures/hosted-site.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Snapshot {
  readonly unmarked: string;
  readonly title?: string;
  readonly scroll?: unknown;
}
interface Comment {
  readonly text: string;
  readonly about: string;
  readonly screenshots: readonly [Snapshot];
  readonly details: {
    readonly pageState?: { readonly description: string; readonly now: string };
    readonly browser?: { readonly reducedMotion?: boolean };
  };
  readonly values?: unknown;
}
interface Seat {
  readonly page: Page;
  readonly person: Person;
  read(comment: string): Promise<Comment>;
}
const afterAll = { ballX: 200, speed: 4 };
const keysOfParts = ["Page values", "Page actions"] as const;

const readsFrom =
  (ask: Loop["ask"]) =>
  async (comment: string): Promise<Comment> => {
    const isThere = async (): Promise<boolean> =>
      (await ask({ word: "comments" })).comments.some(
        (one: { readonly comment: string }) => one.comment === comment,
      );
    await valueAtLast(isThere, true);
    return (await ask({ word: "comments", comment })).comment;
  };

async function commentOnBall({ page, person, read }: Seat): Promise<void> {
  await startGame(page);
  await person.press("Point");
  await person.mark(ballAtFirst.x, ballAtFirst.y);
  await person.write("Too low");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  const { about, details, screenshots } = await read("c1");
  assert.equal(about, "a point in #field on Ball");
  assert.deepEqual(details.pageState, {
    description: "Ball at 400, speed 3",
    now: '{"ballX":400,"speed":3}',
  });
  const browser = page.context().browser() ?? assert.fail("The browser is gone.");
  const { count } = await seePicture(browser, screenshots[0].unmarked);
  assert.ok(count(colors.ball) > 0 && count(colors.paddle) > 0, "both things are in the picture");
  assert.equal(count(colors.nameOfPlayer), 0, "the page leaves out what is private");
}
async function restoreByComment({ page, person }: Seat): Promise<void> {
  await moveBallTo(page, 900);
  await person.press("1");
  await person.press("Restore state");
  await person.sees("The page is back in the state of this comment.");
  assert.deepEqual(await gameNow(page), { ballX: 400, speed: 3 });
  await page.keyboard.press("Escape");
}
async function changeValue({ page, person, read }: Seat): Promise<void> {
  await person.press("Page values");
  await person.sees("Speed");
  await person.look((root) =>
    root.querySelector<HTMLElement>(".row-number [tabindex='0']")?.focus(),
  );
  await page.keyboard.press("ArrowRight");
  assert.equal(await valueAtLast(async () => (await gameNow(page)).speed, 4), 4);
  await person.press("Suggest these values");
  await person.sees("Speed: 3 → 4");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Send now");
  const change = { value: "speed", label: "Speed", from: 3, to: 4 };
  assert.deepEqual((await read("c2")).values, [change]);
}
async function useList({ page, person }: Seat): Promise<void> {
  await person.press("Page actions");
  await person.sees("First level");
  const looks = await person.look((root) =>
    [".page-lists h3", ".page-lists li span"].map((one) => {
      const title = root.querySelector(one);
      return title && getComputedStyle(title).fontWeight;
    }),
  );
  assert.notEqual(looks[0], looks[1], "a list and an entry look different");
  await person.press("Start: First level");
  assert.equal(await valueAtLast(async () => (await gameNow(page)).ballX, 200), 200);
  await person.press("Delete: First level");
  await person.sees("The first level stays.");
}
async function useAll(seat: Seat): Promise<unknown> {
  await commentOnBall(seat);
  await restoreByComment(seat);
  await changeValue(seat);
  await useList(seat);
  return gameNow(seat.page);
}

test("an agent's own window passes all that a page hands over as text", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/page");
  const seat = { page, person: await personAt(page), read: readsFrom(ask) };
  assert.deepEqual(await useAll(seat), afterAll);
});

test("a page begins a comment on a thing that it draws", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await startGame(page);
  await person.seesKey("Point");
  await beginOnBall(page);
  await person.write("Higher");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  assert.equal((await readsFrom(ask)("c1")).about, "a point in #field on Ball");
});

for (const way of ["pressSlowly", "pressByKeyboard"] as const) {
  test(`who takes suggested values away by ${way} writes on and sends`, inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoop(cleanUp);
    const page = await open("/page");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const person = await personAt(page);
    await startGame(page);
    await person.press("Page values");
    await person.sees("Speed");
    await person.look((root) =>
      root.querySelector<HTMLElement>(".row-number [tabindex='0']")?.focus(),
    );
    await page.keyboard.press("ArrowRight");
    await person.press("Suggest these values");
    await person.sees("Speed: 3 → 4");
    await person.write("Faster");
    await person[way]("Do not suggest these values");
    await person.seesNoLonger("Speed: 3 → 4");
    await valueAtLast(person.focused, "Comment");
    await page.keyboard.type("!");
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    const { text, values } = await readsFrom(ask)("c1");
    assert.deepEqual({ text, values }, { text: "Faster!", values: undefined });
  });
}

const long = "This level belongs to another player, who has it open now. ".repeat(3).trim();
const offerLevels = (page: Page, count: number): Promise<void> =>
  page.evaluate(
    ({ refusal, all }) => {
      const entries = Array.from({ length: all }, (_, at) => ({
        id: `level-${at + 1}`,
        title: `Level ${at + 1}.`,
        actions: [
          { id: "start", title: "Start" },
          { id: "delete", title: "Delete", disabledReason: "The levels stay." },
        ],
      }));
      const asked: string[] = [];
      const lists = {
        read: () => [{ id: "levels", title: "Levels", entries }],
        act(_list: string, entry: string) {
          asked.push(entry);
          return Reflect.get(globalThis, "works")
            ? Promise.resolve()
            : Promise.reject(new Error(`${refusal} ${asked.length}`));
        },
      };
      Object.assign(globalThis, { screenFeedback: { lists }, asked, works: false });
    },
    { refusal: long, all: count },
  );
const askedOf = (page: Page): Promise<string[]> =>
  page.evaluate(() => Reflect.get(globalThis, "asked"));

const answerOf = (person: Person, name: string) =>
  person.look((root, pressed) => {
    const keys = [...root.querySelectorAll<HTMLElement>(".page-lists button")];
    const key = keys.find(({ ariaLabel }) => ariaLabel === pressed);
    const answer = key?.closest("li")?.querySelector<HTMLElement>(".answer");
    const { left, right, top, bottom } = answer?.getBoundingClientRect() ?? new DOMRect();
    const isSeenAt = (x: number, y: number): boolean => root.elementFromPoint(x, y) === answer;
    const titles = [...root.querySelectorAll<HTMLElement>(".page-lists :is(h3, span)")];
    const covered = [...keys, ...titles].filter((other) => {
      const box = other.getBoundingClientRect();
      const isBeside = box.left >= right || box.right <= left;
      return !isBeside && box.top < bottom - 0.5 && box.bottom > top + 0.5;
    });
    const { x, y } = key?.getBoundingClientRect() ?? new DOMRect();
    return {
      words: answer?.textContent,
      isWhole: isSeenAt(left + 1, top + 1) && isSeenAt(right - 1, bottom - 1),
      covers: covered.map(({ textContent }) => textContent),
      at: { x: left + 4, y: (top + bottom) / 2 },
      keyAt: { x, y },
      isKeyInSight: key?.contains(root.elementFromPoint(x + 8, y + 8)),
    };
  }, name);

async function pressTwice(
  { page, person }: Pick<Seat, "page" | "person">,
  action: "Delete" | "Start",
  entry: number,
): Promise<void> {
  const name = `${action}: Level ${entry}.`;
  await person.goToKey(name);
  await valueAtLast(async () => (await answerOf(person, name)).isKeyInSight, true);
  const { keyAt } = await answerOf(person, name);
  for (const _ of ["once", "again"]) {
    const before = await askedOf(page);
    await page.mouse.move(keyAt.x + 8, keyAt.y + 8);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
    const after = action === "Start" ? [...before, `level-${entry}`] : before;
    const words = action === "Start" ? `${long} ${after.length}` : "The levels stay.";
    await valueAtLast(async () => (await answerOf(person, name)).words, words);
    const { isWhole, covers, at, keyAt: now } = await answerOf(person, name);
    assert.ok(Math.abs(now.y - keyAt.y) < 1, `${name} moved by ${now.y - keyAt.y}`);
    assert.deepEqual({ isWhole, covers }, { isWhole: true, covers: [] }, name);
    await page.mouse.click(at.x, at.y);
    assert.deepEqual(await askedOf(page), after, name);
  }
}

async function succeedScrolledUp(
  { page, person }: Pick<Seat, "page" | "person">,
  entry: number,
): Promise<void> {
  const name = `Start: Level ${entry}.`;
  const look = (): ReturnType<typeof answerOf> => answerOf(person, name);
  const { keyAt: first } = await look();
  await page.mouse.click(first.x + 8, first.y + 8);
  await valueAtLast(async () => (await look()).words, `${long} 1`);
  await person.look((root) => {
    for (const one of root.querySelectorAll(".page-lists, .collapsible")) {
      one.scrollTop -= 8;
    }
  });
  const { keyAt } = await look();
  assert.ok(keyAt.y - first.y > 4, `${name} went down by ${keyAt.y - first.y}`);
  await page.evaluate(() => Reflect.set(globalThis, "works", true));
  await page.mouse.move(keyAt.x + 8, keyAt.y + 8);
  for (const all of [2, 3]) {
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
    await valueAtLast(async () => (await look()).words, "");
    const { keyAt: now } = await look();
    assert.ok(Math.abs(now.y - keyAt.y) < 1, `${name} moved by ${now.y - keyAt.y}`);
    assert.deepEqual(await askedOf(page), Array(all).fill(`level-${entry}`));
  }
}

const lastInSight = (person: Person): Promise<number> =>
  person.look((root) => {
    const bottomOf = (one: Element): number => one.getBoundingClientRect().bottom;
    const ends = [...root.querySelectorAll(".page-lists, .collapsible")].map(bottomOf);
    const entries = [...root.querySelectorAll(".page-lists li")];
    return entries.filter((one) => bottomOf(one) <= Math.min(...ends)).length;
  });

const looks = [
  ["on a screen", { width: 1280, height: 800 }],
  ["at a zoom of 200 %", { width: 640, height: 400 }],
  ["on a phone", { width: 390, height: 844 }],
] as const;
for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  test(`in ${kind} an answer stands in its entry and no key moves`, here, async (t) => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, ask } = await serveWithTool(cleanUp);
    const page = await (await newProfile(kind, cleanUp)).newPage();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`${url}page`);
    const person = await personAt(page);
    await person.sees("Offline");
    const positionNow = (): Promise<string | undefined> =>
      person.look((root) => root.querySelector<HTMLElement>(".desk.panel")?.dataset.position);
    async function onList(count: number, use: () => Promise<void>): Promise<void> {
      await offerLevels(page, count);
      await person.press("Page actions");
      try {
        await use();
      } finally {
        await person.press("Page actions");
      }
    }
    for (const [where, size] of looks) {
      let last = 0;
      for (const [position, counts] of [
        ["bottom-right", () => [2, 12]],
        ["top-left", () => [last - 1]],
      ] as const) {
        await t.test(`${where}, ${position}`, async () => {
          await page.setViewportSize(size);
          await ask({ word: "set", scope: "user", name: "windows.panel", value: { position } });
          assert.equal(await valueAtLast(positionNow, position), position);
          for (const count of counts()) {
            await onList(count, async () => {
              last = await lastInSight(person);
              for (const entry of [1, count]) {
                await pressTwice({ page, person }, "Delete", entry);
                await pressTwice({ page, person }, "Start", entry);
              }
            });
          }
        });
      }
      await t.test(`${where}, an action that works leaves its key in place`, async () => {
        await onList(12, async () => {
          last = await lastInSight(person);
          assert.ok(last > 2 && last < 12, `${last} entries in sight`);
          await succeedScrolledUp({ page, person }, last);
        });
      });
    }
  });
}

test("an answer outlives a change of the list, and of its entry", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await page.evaluate(() => {
    const start = [{ id: "start", title: "Start" }];
    let entries = ["First", "Second"].map((title) => ({ id: title, title, actions: start }));
    const lists = {
      read: () => [{ id: "levels", title: "Levels", entries }],
      act(_list: string, entry: string) {
        entries =
          entry === "First"
            ? entries.map((one) => ({ ...one, title: `${one.title} level` }))
            : entries.filter(({ id }) => id !== entry);
        return Promise.reject(new Error(`${entry} cannot start.`));
      },
    };
    Object.assign(globalThis, { screenFeedback: { lists } });
  });
  const noteRegions = (): Promise<void> =>
    person.look((root) => {
      const all = [...root.querySelectorAll("[role=status]")];
      Reflect.set(
        globalThis,
        "regions",
        all.filter((one) => one.checkVisibility()),
      );
    });
  const isAnnounced = (words: string): Promise<boolean> =>
    person.look((_root, wanted) => {
      const regions: Element[] = Reflect.get(globalThis, "regions");
      return regions.some((one) => one.checkVisibility() && one.textContent === wanted);
    }, words);
  await person.press("Page actions");
  await noteRegions();
  await person.press("Start: First");
  await person.seesKey("Start: First level");
  await person.sees("First cannot start.");
  assert.equal(await isAnnounced("First cannot start."), true);
  await noteRegions();
  await person.press("Start: Second level");
  await person.seesNoKey("Start: Second level");
  await person.sees("Second cannot start.");
  assert.equal(await isAnnounced("Second cannot start."), true);
  assert.equal(await person.look((root) => root.querySelectorAll(".page-lists li").length), 1);
});

test(
  "a state that the page refuses is not restored, and the person reads why",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoop(cleanUp);
    const page = await open("/page");
    const person = await personAt(page);
    await page.evaluate(() => {
      const state = {
        read: () => ({ description: "Empty", now: 1 }),
        restore: () => Promise.reject(new Error("This state is too old.")),
      };
      Object.assign(globalThis, { screenFeedback: { state } });
    });
    await person.press("Point");
    await person.mark(600, 400);
    await person.write("Look");
    await person.press("Technical details");
    await person.sees("State of the page");
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    await person.press("1");
    await person.press("Restore state");
    const refused = "Not restored: This state is too old.";
    await person.sees(refused);
    assert.ok((await person.hears()).includes(refused), "a screen reader says it too");
  },
);

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`what a page hands over in ${kind}`, () => {
    test("a canvas game is commented, restored, tuned and used", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask } = await serveWithTool(cleanUp);
      await page.goto(`${url}page`);
      const seat = { page, person: await personAt(page), read: readsFrom(ask) };
      assert.deepEqual(await useAll(seat), afterAll);
    });

    test("a page that hands over nothing shows nothing of it", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const page = await (await newProfile(kind, cleanUp)).newPage();
      const { url, ask } = await serveWithTool(cleanUp);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`${url}long`);
      await page.evaluate(() => scrollTo(0, 300));
      const person = await personAt(page);
      await person.press("Point");
      for (const name of keysOfParts) {
        await person.seesNoKey(name);
      }
      await person.mark(600, 400);
      await person.write("Look");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      await person.press("1");
      await person.seesNoKey("Restore state");
      const { comment } = await ask({ word: "comments", comment: "c1" });
      const { details, screenshots } = comment as Comment;
      assert.equal("pageState" in details, false);
      assert.equal(details.browser?.reducedMotion, true);
      const [{ title, scroll }] = screenshots;
      assert.deepEqual({ title, scroll }, { title: "Long", scroll: { x: 0, y: 300 } });
    });

    test("a page begins a comment before the tool is loaded", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveHosted(cleanUp, goodTag);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(`${url}/page`);
      const person = await personAt(page);
      await person.sees("Feedback");
      await startGame(page);
      await beginOnBall(page);
      await person.write("Higher");
      await person.shows(["1"]);
      assert.equal(await person.words("Comment"), "Higher");
    });

    test("a page opens and closes the tool, and keeps a corner clear", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveHosted(cleanUp, goodTag);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(`${url}/page`);
      const person = await personAt(page);
      await person.sees("Feedback");
      await startGame(page);
      await keepCornerClear(page);
      const cornerOfKey = (): Promise<string | undefined> =>
        person.look((root) => root.querySelector<HTMLElement>(".launcher")?.dataset.corner);
      assert.equal(await valueAtLast(cornerOfKey, "bottom-left"), "bottom-left");
      await tellTool(page, "open");
      await page.waitForSelector('[data-screen-feedback="tool"]', { state: "attached" });
      const panelNow = (): Promise<unknown> =>
        person.look((root) => {
          const panel = root.querySelector<HTMLElement>(".desk.panel");
          return [panel?.dataset.position, panel?.matches("[data-collapsed]")];
        });
      const isOpen = ["bottom-left", false];
      assert.deepEqual(await valueAtLast(panelNow, isOpen), isOpen);
      await tellTool(page, "close");
      const isClosed = ["bottom-left", true];
      assert.deepEqual(await valueAtLast(panelNow, isClosed), isClosed);
      await tellTool(page, "open");
      assert.deepEqual(await valueAtLast(panelNow, isOpen), isOpen);
    });
  });
}
