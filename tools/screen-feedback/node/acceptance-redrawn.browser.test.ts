import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { type Run, runOn } from "./fixtures/acceptance.ts";
import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

interface Case {
  readonly isAlike: boolean;
  readonly every: number;
  readonly hold: number;
}
interface Noted {
  readonly acted: readonly string[];
  readonly drawn: readonly number[];
  readonly events: readonly (readonly [type: string, at: number])[];
}
const cases: readonly Case[] = [
  { isAlike: false, every: 0, hold: 90 },
  { isAlike: false, every: 1000, hold: 30 },
  { isAlike: false, every: 1000, hold: 90 },
  { isAlike: false, every: 1000, hold: 200 },
  { isAlike: false, every: 250, hold: 90 },
  { isAlike: true, every: 1000, hold: 90 },
];
const presses = 40;
const middleOfSecond = (root: ShadowRoot): { x: number; y: number } | null => {
  const box = [...root.querySelectorAll(".page-lists button")].at(1)?.getBoundingClientRect();
  return box && box.width > 0 ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
};
const roundIn = (root: ShadowRoot): string =>
  root.querySelector(".page-lists h3")?.textContent ?? "";
const noteEvents = (): void => {
  const noted = { acted: [], drawn: [], events: [] as [string, number][] };
  Object.assign(globalThis, { noted });
  for (const type of ["pointerdown", "pointerup", "click"]) {
    addEventListener(type, (event) => void noted.events.push([type, event.timeStamp]), {
      capture: true,
    });
  }
};

async function drawAgain(page: Page, { isAlike, every }: Case): Promise<void> {
  await page.evaluate(
    (given) => {
      clearInterval(Reflect.get(globalThis, "again") as number);
      const noted = Reflect.get(globalThis, "noted") as { acted: string[]; drawn: number[] };
      const now = { round: 0, hear: (): void => undefined };
      const entries = [1, 2, 3].map((at) => ({
        id: `m${at}`,
        title: given.isAlike ? "Moment" : `Moment ${at}`,
        actions: [{ id: "load", title: "Load" }],
      }));
      const lists = {
        read: () => [{ id: "moments", title: `Round ${now.round % 10}`, entries }],
        act: async (_list: string, entry: string) => void noted.acted.push(entry),
      };
      const subscribe = (changed: () => void): (() => void) => {
        now.hear = changed;
        return () => undefined;
      };
      Object.assign(globalThis, { screenFeedback: { lists, subscribe } });
      const next = (): void => {
        now.round += 1;
        noted.drawn.push(performance.now());
        now.hear();
      };
      Object.assign(globalThis, { again: given.every > 0 ? setInterval(next, given.every) : 0 });
    },
    { isAlike, every },
  );
  await page.waitForTimeout(1200);
}
async function pressOnce({ page, person }: Run, hold: number): Promise<Noted> {
  const at = (await person.look(middleOfSecond)) ?? assert.fail("There is no key.");
  await page.evaluate("noted.acted.length = noted.drawn.length = noted.events.length = 0");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.waitForTimeout(hold);
  await page.mouse.up();
  await page.waitForTimeout(650 + Math.random() * 1000);
  return (await page.evaluate("noted")) as Noted;
}
async function openList({ page, person, has, press }: Run): Promise<void> {
  const openers = ["Expand", "Unfold", "Page actions", "Lists of the page"];
  for (const opener of (await person.look(middleOfSecond)) ? [] : openers) {
    if (await has(opener)) {
      await press(opener);
      await page.waitForTimeout(600);
    }
  }
}
function readOf({ acted, drawn, events }: Noted) {
  const atOf = (type: string): number => events.find(([one]) => one === type)?.[1] ?? Number.NaN;
  const [down, up] = [atOf("pointerdown"), atOf("pointerup")];
  return {
    held: up - down,
    isArrived: acted.join() === "m2",
    isWrong: !["", "m2"].includes(acted.join()),
    isDrawnWhileHeld: drawn.some((at) => at >= down && at <= up),
    hasClick: !Number.isNaN(atOf("click")),
  };
}

for (const kind of kinds) {
  test(`${kind}: a press while the list is drawn again`, { timeout: 900_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const site = await serveWithTool(cleanUp);
    const profile = await newProfile(kind, cleanUp);
    if (kind !== "chromium") {
      await noteRoots(profile);
    }
    await profile.addInitScript(noteEvents);
    const page = await profile.newPage();
    await page.goto(`${site.url}acceptance/plants`);
    const run = await runOn(page, `redrawn/${kind}`, { looks: false });
    await page.waitForTimeout(1200);
    for (const one of cases) {
      const names = one.isAlike ? "same names" : "own names";
      const what = `${names}, drawn again every ${one.every || "never"} ms, held ${one.hold} ms`;
      await run.step(what, async () => {
        await drawAgain(page, one);
        await openList(run);
        const all: ReturnType<typeof readOf>[] = [];
        for (let times = 0; times < presses; times += 1) {
          all.push(readOf(await pressOnce(run, one.hold)));
        }
        const drawn = all.filter(({ isDrawnWhileHeld }) => isDrawnWhileHeld);
        const calm = all.filter(({ isDrawnWhileHeld }) => !isDrawnWhileHeld);
        const arrivedOf = (some: typeof all): string =>
          `${some.filter(({ isArrived }) => isArrived).length} of ${some.length}`;
        const held = all.map((each) => each.held).toSorted((first, second) => first - second);
        run.note(
          `PRESSED ${what}: ${arrivedOf(all)} arrived, ${all.filter(({ isWrong }) => isWrong).length} wrong; drawn while held: ${arrivedOf(drawn)} arrived, ${drawn.filter(({ hasClick }) => hasClick).length} with a click of the browser; not drawn while held: ${arrivedOf(calm)} arrived; really held ${Math.round(held[0] ?? 0)} to ${Math.round(held.at(-1) ?? 0)} ms, middle ${Math.round(held[presses / 2] ?? 0)}`,
        );
      });
    }
    await run.step("released beside the list", async () => {
      await drawAgain(page, { isAlike: false, every: 250, hold: 90 });
      const at = (await run.person.look(middleOfSecond)) ?? assert.fail("There is no key.");
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(40, 40);
      await page.waitForTimeout(600);
      await page.mouse.up();
      const seen = new Set<string>();
      for (let times = 0; times < 8; times += 1) {
        await page.waitForTimeout(260);
        seen.add(await run.person.look(roundIn));
      }
      run.note(
        `AFTER A PRESS RELEASED OUTSIDE: ${seen.size} rounds seen${seen.size < 4 ? " WRONG, THE LIST STANDS STILL" : ""}`,
      );
    });
    assert.deepEqual(run.failed(), []);
  });
}
