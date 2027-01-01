import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import {
  ballAtFirst,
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
  readonly about: string;
  readonly screenshots: readonly [Snapshot];
  readonly details: {
    readonly pageState?: { readonly about: string; readonly now: string };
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
const keysOfParts = ["Values of the page", "Lists of the page"] as const;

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
    about: "Ball at 400, speed 3",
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
  await person.press("Values of the page");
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
  await person.press("Lists of the page");
  await person.sees("First level");
  const looks = await person.look((root) =>
    [".page-lists h3", ".page-lists li > span"].map((one) => {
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
        read: () => ({ about: "Empty", now: 1 }),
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
          return [panel?.dataset.place, panel?.matches("[data-folded]")];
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
