import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Box, Point } from "../core/shapes.ts";
import { type Loop, openLoopOfNewPerson } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { comment, inBrowser, openLoopFor } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

interface Seen extends Box {
  readonly position: string;
  readonly isCollapsed: boolean;
}
const windowNow = (person: Person): Promise<Seen> =>
  person.look((root) => {
    const node = root.querySelector<HTMLElement>(".desk");
    const { x = 0, y = 0, width = 0, height = 0 } = node?.getBoundingClientRect() ?? {};
    const [position = "", isCollapsed = false] = [
      node?.dataset.position,
      node?.matches("[data-collapsed]"),
    ];
    return { x, y, width, height, position, isCollapsed };
  });
const gripOf = (person: Person): Promise<Point> =>
  person.look((root) => {
    const { x = 0, y = 0 } = root.querySelector(".grip")?.getBoundingClientRect() ?? {};
    return { x: x + 20, y: y + 10 };
  });
async function edgeOf(person: Person, across: number, down: number): Promise<Point> {
  const all = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".desk > .resize-handle")].map((edge) => {
      const { x, y, width, height } = edge.getBoundingClientRect();
      const { across: toSide, down: toEnd } = edge.dataset;
      return { toSide, toEnd, x: x + width / 2, y: y + height / 2 };
    }),
  );
  const found = all.find((edge) => edge.toSide === `${across}` && edge.toEnd === `${down}`);
  assert.ok(found);
  return { x: found.x, y: found.y };
}
const previewNow = (person: Person): Promise<Box> =>
  person.look((root) => {
    const { x, y, width, height } =
      root.querySelector(".landing")?.getBoundingClientRect() ?? new DOMRect();
    return { x, y, width, height };
  });
async function pull(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
}
const keptIn = ({ personFile }: Loop) => JSON.parse(readFileSync(personFile, "utf8")).windows.panel;
const positionAtLast = (person: Person, wanted: string): Promise<string> =>
  valueAtLast(async () => (await windowNow(person)).position, wanted);
const near = (one: number, other: number): boolean => Math.abs(one - other) < 2;

async function openAt(cleanUp: AsyncDisposableStack, width = 1280, height = 800) {
  const loop = await openLoopFor(width)(cleanUp);
  const page = await loop.open("/next");
  await page.setViewportSize({ width, height });
  await page.reload();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  return { loop, page, person: await personAt(page) };
}

async function spokenPositions(page: Page) {
  const driver = await page.context().newCDPSession(page);
  const { nodes } = await driver.send("Accessibility.getFullAXTree");
  return nodes
    .filter(({ role }) => role?.value === "menuitemradio")
    .map(({ name, properties = [] }) => ({
      name: String(name?.value),
      isHere: properties.some(({ name, value }) => name === "checked" && value.value === "true"),
    }));
}
const faultsOfMenu = (person: Person): Promise<string[]> =>
  person.look((root) => {
    const menu = root.querySelector(".menu") ?? root.host;
    const { left, top, right, bottom } = menu.getBoundingClientRect();
    const faults = {
      "it is outside the window": Math.min(left, top, innerWidth - right, innerHeight - bottom) < 0,
      "it scrolls sideways": menu.scrollWidth > menu.clientWidth,
      "it scrolls": menu.scrollHeight > menu.clientHeight,
    };
    return Object.entries(faults).flatMap(([fault, isSo]) => (isSo ? [fault] : []));
  });
const faultsOfAreas = (person: Person): Promise<string[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".position")].flatMap((area) => {
      const text = document.createRange();
      text.selectNodeContents(area);
      const [words, room] = [text.getBoundingClientRect(), area.getBoundingClientRect()];
      const isCut = words.width > room.width || words.height > room.height;
      const isSmall = room.width < 24 || room.height < 24;
      return [
        ...(isCut ? [`${area.ariaLabel}: ${area.textContent} is cut`] : []),
        ...(isSmall ? [`${area.ariaLabel} is small`] : []),
      ];
    }),
  );

suite("the positions of the panel", () => {
  test("a drag shows where the panel lands, and there it lands and stays", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp);
    assert.equal((await windowNow(person)).position, "bottom-right");
    for (const [hand, position] of [
      [{ x: 4, y: 400 }, "left"],
      [{ x: 1276, y: 400 }, "right"],
      [{ x: 640, y: 796 }, "bottom"],
      [{ x: 4, y: 60 }, "top-left"],
    ] as const) {
      await pull(page, await gripOf(person), hand);
      const preview = await previewNow(person);
      await page.waitForTimeout(300);
      await page.mouse.up();
      assert.equal(await positionAtLast(person, position), position);
      const { x, y, width, height } = await windowNow(person);
      assert.ok(near(x, preview.x) && near(y, preview.y), position);
      assert.ok(near(width, preview.width) && near(height, preview.height), position);
    }
    assert.equal(keptIn(loop).position, "top-left");
    await page.reload();
    assert.equal(await positionAtLast(await personAt(page), "top-left"), "top-left");
  });

  test(
    "dropped in the middle it floats, and a double click docks it again",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openAt(cleanUp);
      await pull(page, await gripOf(person), { x: 500, y: 300 });
      await page.mouse.up();
      const floating = await windowNow(person);
      assert.deepEqual([floating.position, floating.x], ["floating", 470]);
      const grip = await gripOf(person);
      await page.mouse.dblclick(grip.x, grip.y);
      assert.equal(await positionAtLast(person, "bottom-right"), "bottom-right");
      const docked = await gripOf(person);
      await page.mouse.dblclick(docked.x, docked.y);
      assert.equal(await positionAtLast(person, "floating"), "floating");
      assert.equal((await windowNow(person)).x, floating.x);
      await page.setViewportSize({ width: 600, height: 400 });
      const { x, y, width, height } = await windowNow(person);
      assert.ok(x >= 0 && y >= 0 && x + width <= 600 && y + height <= 400);
    },
  );

  test("Escape puts a panel back that is still in the hand", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openAt(cleanUp);
    const before = await windowNow(person);
    await pull(page, await gripOf(person), { x: 4, y: 400 });
    await page.keyboard.press("Escape");
    assert.deepEqual(await windowNow(person), before);
    await page.mouse.move(300, 300);
    await page.mouse.up();
    assert.deepEqual(await windowNow(person), before);
  });

  test("the edges that are free change the size, and the docked ones stay", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp);
    const before = await windowNow(person);
    const edge = await edgeOf(person, -1, 0);
    await pull(page, edge, { x: edge.x - 80, y: edge.y });
    await page.mouse.up();
    const wider = await windowNow(person);
    assert.ok(near(wider.width, before.width + 80), String(wider.width));
    assert.ok(near(wider.x + wider.width, before.x + before.width));
    assert.deepEqual(Object.keys(keptIn(loop)), ["isCollapsed", "width"]);
    const top = await edgeOf(person, 0, -1);
    await pull(page, top, { x: top.x, y: top.y - 100 });
    await page.mouse.up();
    assert.ok(near((await windowNow(person)).height, wider.height + 100));
    assert.deepEqual(await edgeOf(person, 1, 0), { x: 0, y: 0 });
  });

  test("without a mouse the panel moves, changes its size and docks", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openAt(cleanUp);
    const before = await windowNow(person);
    await person.look((root) => root.querySelector<HTMLElement>(".desk")?.focus());
    await page.keyboard.press("Shift+ArrowUp");
    await page.keyboard.press("ArrowLeft");
    const moved = await windowNow(person);
    assert.equal(moved.position, "floating");
    assert.ok(near(moved.x, before.x - 12) && near(moved.y, before.y - 48));
    await page.keyboard.press("Alt+Shift+ArrowRight");
    assert.ok(near((await windowNow(person)).width, before.width + 48));
    await page.keyboard.press("Alt+Shift+ArrowDown");
    assert.ok(near((await windowNow(person)).height, before.height + 48));

    await person.goToKey("Position");
    await page.keyboard.press("Enter");
    assert.equal(await person.focused(), "Floating", "it begins where the panel is");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await person.focused(), "Left side");
    await page.keyboard.press("Enter");
    assert.equal(await positionAtLast(person, "left"), "left");
    assert.equal(await person.focused(), "Position");
    const side = await windowNow(person);
    assert.deepEqual([side.x, side.y, side.height], [0, 0, 800]);
  });

  test(
    "the picture of the positions tells a screen reader and the keys all that a list would",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openAt(cleanUp);
      await person.goToKey("Position");
      await page.keyboard.press("Enter");
      const spoken = await spokenPositions(page);
      const all = [
        "Left side",
        "Top left",
        "Bottom left",
        "Floating",
        "Top right",
        "Bottom right",
        "Right side",
        "Bottom side",
      ];
      assert.deepEqual(
        spoken.toSorted((one, other) => one.name.localeCompare(other.name)),
        all
          .map((name) => ({ name, isHere: name === "Bottom right" }))
          .toSorted((one, other) => one.name.localeCompare(other.name)),
      );
      const passed: string[] = [];
      await page.keyboard.press("Home");
      for (const _ of all) {
        passed.push(await person.focused());
        await page.keyboard.press("ArrowDown");
      }
      assert.deepEqual(passed, all, "the arrow down passes each of them");
      assert.equal(await person.focused(), all[0], "and begins again");
      await page.keyboard.press("End");
      assert.equal(await person.focused(), all.at(-1));
      await page.keyboard.press("Home");
      const across: string[] = [];
      for (const _ of [1, 2, 3, 4, 5]) {
        across.push(await person.focused());
        await page.keyboard.press("ArrowRight");
      }
      assert.deepEqual(across.toSpliced(1, 1).toSpliced(2, 1), [
        "Left side",
        "Floating",
        "Right side",
      ]);
      assert.equal(await person.focused(), "Right side", "at the end it stays");
      await page.keyboard.press("Escape");
      assert.equal(await person.focused(), "Position");
      await person.seesNoKey("Floating");
      assert.equal(await positionAtLast(person, "bottom-right"), "bottom-right");
    },
  );

  for (const [width, height] of [
    [1600, 900],
    [640, 400],
    [480, 640],
  ] as const) {
    test(`the picture of the positions fits, ${width} x ${height}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { loop, person } = await openAt(cleanUp, width, height);
      for (const textSize of [100, 160]) {
        await loop.ask({ word: "set", scope: "user", name: "textSize", value: textSize });
        await person.press("Position");
        await person.seesKey("Bottom side");
        const faults = [...(await faultsOfMenu(person)), ...(await faultsOfAreas(person))];
        assert.deepEqual(faults, [], `text ${textSize} %`);
        await person.press("Position");
      }
    });
  }

  test("chosen to float, it keeps its distance from each edge", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, person } = await openAt(cleanUp);
    for (const position of ["bottom", "left", "right", "bottom"]) {
      const value = { position };
      await loop.ask({ word: "set", scope: "user", name: "windows.panel", value });
      assert.equal(await positionAtLast(person, position), position);
      await person.press("Position");
      await person.press("Floating");
      assert.equal(await positionAtLast(person, "floating"), "floating");
      const { x, y, width, height } = await windowNow(person);
      const least = Math.min(x, y, 1280 - x - width, 800 - y - height);
      assert.ok(least >= 12, `${least} px from an edge, after ${position}`);
    }
  });

  test(
    "the agent and other pages place it too, and a page from the right starts at the left",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { loop, page, person } = await openAt(cleanUp);
      await page.evaluate(() => {
        document.documentElement.dir = "rtl";
      });
      assert.equal(await positionAtLast(person, "bottom-left"), "bottom-left");
      await loop.ask({
        word: "set",
        scope: "user",
        name: "windows.panel",
        value: { position: "top-right" },
      });
      assert.equal(await positionAtLast(person, "top-right"), "top-right");
    },
  );

  test("it is small at first, and stays large once it was expanded", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoopOfNewPerson(cleanUp);
    const page = await open("/next");
    const person = await personAt(page);
    assert.equal(page.viewportSize()?.width, 1280);
    assert.equal((await windowNow(person)).isCollapsed, true);
    await person.press("Whole page");
    await person.write("Wider");
    assert.equal((await windowNow(person)).isCollapsed, false, "there is room to write");
    await person.press("Add");
    await person.seesKey("Expand");
    await person.press("Expand");
    await person.sees("Wider");
    await page.reload();
    await (await personAt(page)).sees("Wider");
  });

  test("settings change its size by press, and put the whole layout back", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp);
    await person.press("Settings");
    const before = await windowNow(person);
    await person.press("Wider");
    const wider = await windowNow(person);
    await person.press("Higher");
    const higher = await windowNow(person);
    assert.ok(wider.width > before.width + 30, `${wider.width} after ${before.width}`);
    assert.ok(higher.height > wider.height + 30, `${higher.height} after ${wider.height}`);
    await person.press("Narrower");
    await person.press("Lower");
    const same = await windowNow(person);
    assert.ok(near(same.width, before.width) && near(same.height, wider.height));
    const keysOff = (): Promise<(string | null)[]> =>
      person.look((root) =>
        [...root.querySelectorAll<HTMLButtonElement>(".layout-row button:disabled")].map(
          ({ ariaLabel }) => ariaLabel,
        ),
      );
    await loop.ask({
      word: "set",
      scope: "user",
      name: "windows.files",
      value: { position: "left" },
    });
    for (const [position, off] of [
      ["bottom", ["Narrower", "Wider"]],
      ["left", ["Lower", "Higher"]],
    ] as [string, string[]][]) {
      await loop.ask({ word: "set", scope: "user", name: "windows.panel", value: { position } });
      assert.deepEqual(await valueAtLast<(string | null)[]>(keysOff, off), off);
    }
    await person.press("Reset layout");
    assert.equal(await positionAtLast(person, "bottom-right"), "bottom-right");
    const kept = (): unknown => JSON.parse(readFileSync(loop.personFile, "utf8")).windows;
    assert.deepEqual(await valueAtLast(async () => kept(), {}), {});
    await person.press("Settings");
    await person.seesKey("Expand");
    await page.keyboard.press("Escape");
  });

  test("settings stay in view when the comment behind them is sent", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open } = await openLoopOfNewPerson(cleanUp);
    const person = await personAt(await open("/next"));
    await person.press("Whole page");
    await person.write("Wider");
    await person.press("Settings");
    await person.press("Send all");
    await person.seesNoKey("Send all");
    const areSettingsSeen = (): Promise<boolean | undefined> =>
      person.look(
        (root) => root.querySelector(".settings:not([hidden])")?.checkVisibility() === true,
      );
    assert.equal(await areSettingsSeen(), true);
    await person.press("Collapse");
    assert.equal(await valueAtLast(areSettingsSeen, false), false);
    await person.press("Settings");
    assert.equal(await valueAtLast(areSettingsSeen, true), true, "the key shows them again");
  });

  test("it collapses while a comment is written, and keeps the words", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person } = await openAt(cleanUp);
    await person.press("Whole page");
    await person.write("Half a");
    const isWritingSeen = (): Promise<boolean | undefined> =>
      person.look((root) => root.querySelector(".editor")?.checkVisibility());
    await person.press("Collapse");
    assert.equal(await valueAtLast(isWritingSeen, false), false);
    await person.press("Expand");
    assert.equal(await valueAtLast(isWritingSeen, true), true);
    assert.equal(await person.words("Comment"), "Half a");

    await person.press("Collapse");
    assert.equal(await valueAtLast(isWritingSeen, false), false);
    await person.press("Whole page");
    assert.equal(await valueAtLast(isWritingSeen, true), true, "a new one opens it");
  });

  test("it lets the place be seen that it covers, for a moment", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp);
    const standAt = (position: string): Promise<unknown> =>
      loop.ask({ word: "set", scope: "user", name: "windows.panel", value: { position } });
    await standAt("top-left");
    assert.equal(await positionAtLast(person, "top-left"), "top-left");
    await page.evaluate(() => {
      document.body.innerHTML = `<p id="low">Low</p>`;
      document
        .getElementById("low")
        ?.setAttribute("style", "position: fixed; right: 80px; bottom: 60px");
    });
    await comment(page, person, "#low");
    await standAt("bottom-right");
    assert.equal(await positionAtLast(person, "bottom-right"), "bottom-right");
    const opacity = (): Promise<string> =>
      person.look((root) => getComputedStyle(root.querySelector(".desk") ?? root.host).opacity);
    assert.equal(await opacity(), "1");
    await person.press("Show the place of comment 1");
    assert.equal(await valueAtLast(opacity, "0.25"), "0.25");
    assert.equal(await valueAtLast(opacity, "1"), "1");
  });

  test(
    "in a narrow window it is a sheet that the head makes higher, lower and collapsed",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person } = await openAt(cleanUp, 390, 844);
      assert.equal((await windowNow(person)).isCollapsed, true);
      const grip = await gripOf(person);
      await pull(page, grip, { x: grip.x, y: 400 });
      await page.mouse.up();
      const high = await windowNow(person);
      assert.deepEqual([high.isCollapsed, high.x, high.width], [false, 0, 390]);
      const heights = await person.look((root) => {
        const least = (keys: string): number =>
          Math.min(
            ...[...root.querySelectorAll<HTMLElement>(keys)]
              .filter((key) => key.checkVisibility())
              .map((key) => key.offsetHeight),
          );
        return { row: least(".tools button"), head: least("header button") };
      });
      assert.deepEqual(heights, { row: 44, head: 40 }, "the keys of a sheet are for fingers");
      assert.ok(near(high.y + high.height, 844) && high.height > 420, JSON.stringify(high));
      await pull(page, await gripOf(person), { x: grip.x, y: 780 });
      await page.mouse.up();
      assert.equal((await windowNow(person)).isCollapsed, true);
    },
  );

  test("a sheet steps aside while something is marked, and its tools stay", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp, 390, 844);
    await person.press("Expand");
    await person.seesKey("Collapse");
    const toolsNow = (): Promise<number | undefined> =>
      person.look((root) => root.querySelector(".tools")?.getBoundingClientRect().y);
    const before = await toolsNow();
    await person.press("Point");
    await person.mayMark();
    assert.equal((await windowNow(person)).isCollapsed, true);
    assert.equal(await toolsNow(), before);
    await page.keyboard.press("Escape");
    await person.isOff("Point");
    assert.equal((await windowNow(person)).isCollapsed, false);
    await person.press("Point");
    await person.press("Expand");
    await person.seesKey("Collapse");
    assert.equal(keptIn(loop).isCollapsed, false);
  });
});
