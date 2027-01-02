import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { ballAtFirst } from "./fixtures/canvas-game.ts";
import { serveHosted } from "./fixtures/hosted-site.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import {
  happenedIn,
  removeGame,
  removePanel,
  removePart,
  standGameWithoutValues,
  standPanel,
  standPart,
  turnPanelTo,
  windNow,
} from "./fixtures/page-parts.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Seat {
  readonly page: Page;
  readonly person: Person;
  readonly ask: Loop["ask"];
}
function happeningsIn(page: Page): (...next: readonly string[]) => Promise<unknown> {
  const all: string[] = [];
  return (...next) => {
    all.push(...next);
    return valueAtLast(() => happenedIn(page), [...all]);
  };
}
const orders = {
  "a game and then a panel": [standGameWithoutValues, standPanel],
  "a panel and then a game": [standPanel, standGameWithoutValues],
} as const;

async function useGame({ page, person, ask }: Seat): Promise<void> {
  await person.press("Point");
  await person.mark(ballAtFirst.x, ballAtFirst.y);
  await person.write("Too low");
  await page.keyboard.press("Control+Enter");
  await person.seesAllSent();
  const { about, details } = (await ask({ word: "comments", comment: "c1" })).comment;
  assert.deepEqual(
    [about, details.pageState.description],
    ["a point in #field on Ball", "Ball at 400, speed 3"],
  );
}
async function usePanel({ page, person }: Omit<Seat, "ask">): Promise<void> {
  await person.press("Page values");
  await person.sees("Wind");
  await person.look((root) =>
    root.querySelector<HTMLElement>(".row-number [tabindex='0']")?.focus(),
  );
  await page.keyboard.press("ArrowRight");
  assert.equal(await valueAtLast(() => windNow(page), 6), 6);
  await turnPanelTo(page, "sea");
  await person.sees("Waves");
}

suite("parts of a page that do not know each other", () => {
  for (const [order, [first, second]] of Object.entries(orders)) {
    test(`${order} both hand something over`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask } = await openLoop(cleanUp);
      const page = await open("/page");
      const person = await personAt(page);
      await first(page);
      await second(page);
      await useGame({ page, person, ask });
      await usePanel({ page, person });
      assert.equal(await windNow(page), 6);
    });
  }

  test("a game or a panel that goes away takes only its own things along", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask } = await openLoop(cleanUp);
    const page = await open("/page");
    const person = await personAt(page);
    await standPanel(page);
    await standGameWithoutValues(page);
    await person.seesKey("Page values");
    await person.seesKey("Page actions");
    await removeGame(page);
    await person.seesNoKey("Page actions");
    await usePanel({ page, person });
    await person.press("Page values");
    await standGameWithoutValues(page);
    await removePanel(page);
    await person.seesNoKey("Page values");
    await person.seesKey("Page actions");
    await useGame({ page, person, ask });
    assert.equal(await windNow(page), 6);
  });

  test(
    "the lists and the objects of two parts are joined, and each is held",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open, ask } = await openLoop(cleanUp);
      const page = await open("/game");
      const person = await personAt(page);
      await standPart(page, "Boats", 100);
      await standPart(page, "Birds", 300);
      const happens = happeningsIn(page);
      await person.press("Page actions");
      await person.sees("List of Boats");
      await person.press("Start: Birds");
      await happens("Boats is heard", "Birds is heard", "Birds started");
      await person.press("Page actions");
      await person.seesNoKey("Start: Birds");
      await person.press("Point");
      await happens("Boats held", "Birds held");
      await person.mark(100, 350);
      await person.write("Too many");
      await page.keyboard.press("Control+Enter");
      await person.seesAllSent();
      const { about } = (await ask({ word: "comments", comment: "c1" })).comment;
      assert.equal(about, "a point in #game on Birds");
      await happens("Boats went on", "Birds went on");
      await person.press("Point");
      await happens("Boats held", "Birds held");
      await removePart(page, "Birds");
      await happens("Birds went on");
      await page.keyboard.press("Escape");
      await happens("Boats went on");
      await person.press("Page actions");
      await person.seesKey("Start: Boats");
      await person.seesNoKey("Start: Birds");
    },
  );

  test(
    "a second list with the same id is refused, and the first one stays",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openLoop(cleanUp);
      const page = await open("/game");
      const person = await personAt(page);
      await standPart(page, "Boats", 100);
      const refused = page.waitForEvent("pageerror");
      await standPart(page, "Boats", 300);
      await person.press("Page actions");
      const { message } = await refused;
      assert.equal(message, 'Two parts of this page hand over a list with the id "list of Boats".');
      await person.press("Start: Boats");
      await valueAtLast(
        () => happenedIn(page),
        ["Boats is heard", "Boats is heard", "Boats started"],
      );
    },
  );
});

for (const kind of kinds) {
  suite(`parts of a page in ${kind}`, { skip: whyNot(kind), timeout: 60_000 }, () => {
    for (const [with_, stand] of [
      ["alone", []],
      ["beside a game", [standGameWithoutValues]],
    ] as const) {
      test(`a tuning panel ${with_} hands its values over by itself`, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { url } = await serveWithTool(cleanUp);
        const page = await (await newProfile(kind, cleanUp)).newPage();
        await page.goto(`${url}page`);
        const person = await personAt(page);
        await standPanel(page);
        for (const one of stand) {
          await one(page);
        }
        await usePanel({ page, person });
        assert.equal(await windNow(page), 6);
      });
    }

    test("parts that stood before the tool was loaded are heard, each once", async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveHosted(cleanUp);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.goto(`${url}/page`);
      const person = await personAt(page);
      await person.sees("Feedback");
      await standPanel(page);
      await standPart(page, "Boats", 100);
      const happens = happeningsIn(page);
      await happens("Boats is heard");
      await person.press("Feedback");
      await usePanel({ page, person });
      await person.seesKey("Page actions");
      assert.deepEqual(await happenedIn(page), ["Boats is heard", "Boats is heard"]);
    });
  });
}
