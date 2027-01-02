import assert from "node:assert/strict";
import { test } from "node:test";

import { examples } from "../core/fixtures/changed-request.ts";
import { asked } from "./fixtures/asked.ts";
import type { Person } from "./fixtures/person.ts";
import { type Item, readRows } from "./fixtures/rows-of-controls.ts";
import {
  cards,
  comment,
  inBrowser,
  pressInSettings,
  type Stage,
  stageWith,
} from "./fixtures/stage.ts";
import { lastValue } from "./fixtures/value-at-last.ts";

interface Setup {
  readonly size: { readonly width: number; readonly height: number };
  readonly colorScheme?: "dark" | "light";
  readonly textSize?: number;
}
const wide = { width: 1280, height: 800 };
const setups: Readonly<Record<string, Setup>> = {
  "1280 px, light": { size: wide, colorScheme: "light" },
  "1280 px, dark": { size: wide, colorScheme: "dark" },
  "390 px": { size: { width: 390, height: 844 } },
  "zoom 200 %": { size: { width: 640, height: 400 } },
  "large text": { size: wide, textSize: 160 },
};
const requests = Object.keys(examples) as (keyof typeof examples)[];
const longest = { ...inBrowser, timeout: 90_000 };

async function prepare({ page, ask }: Stage, { colorScheme = "light", textSize }: Setup) {
  await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
  if (textSize !== undefined) {
    await ask({ word: "set", scope: "user", name: "textSize", value: textSize });
  }
}
const spread = (all: readonly number[]): number => Math.max(...all) - Math.min(...all);
function differenceIn(items: readonly Item[]): string[] {
  const controls = items.flatMap(({ name, isControl, edge }) =>
    isControl && edge ? [{ name, ...edge }] : [],
  );
  const isApart =
    controls.length > 1 &&
    (["top", "bottom"] as const).some((side) => spread(controls.map((one) => one[side])) > 0.5);
  const placeOf = ({ name, top, bottom }: (typeof controls)[number]): string =>
    `${name} ${top.toFixed(1)}-${bottom.toFixed(1)}`;
  return isApart ? [controls.map(placeOf).join(" | ")] : [];
}
async function measure(person: Person, place: string): Promise<string[]> {
  const read = async (): Promise<string[]> => {
    const rows = await person.look(readRows);
    return rows.flatMap(({ items }) => differenceIn(items));
  };
  return (await lastValue(read, [])).map((difference) => `${place}: ${difference}`);
}

for (const [name, setup] of Object.entries(setups)) {
  const { size } = setup;
  test(`controls in one row end on one line, ${name}`, longest, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await stageWith(cleanUp, cards, size.width);
    const { page, person, ask } = stage;
    await page.setViewportSize(size);
    await prepare(stage, setup);
    await ask({ word: "progress", text: "Changing the size" });
    const found = await measure(person, "empty");
    await comment(page, person, "#north");
    found.push(...(await measure(person, "with a draft")));
    await person.press("Whole page");
    await person.write("Half");
    found.push(...(await measure(person, "writing")));
    await page.keyboard.press("Enter");
    await person.seesNoLonger("Send now");
    await person.press("Settings");
    found.push(...(await measure(person, "settings")));
    await person.press("Settings");
    await pressInSettings(person, "Themes");
    await person.pressByKeyboard("Save as");
    found.push(...(await measure(person, "name of a theme")));
    await page.keyboard.press("Escape");
    await person.pressByKeyboard("Customize theme");
    found.push(...(await measure(person, "customize")));
    assert.deepEqual(found, []);
  });

  test(`controls of a request in one row end on one line, ${name}`, longest, async () => {
    const found: string[] = [];
    for (const one of requests) {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, one, {}, size);
      await prepare(stage, setup);
      found.push(...(await measure(stage.person, one)));
      await stage.person.press("Details");
      found.push(...(await measure(stage.person, `${one}, details`)));
    }
    assert.deepEqual(found, []);
  });
}

for (const width of [1280, 390]) {
  test(
    `at ${width} px what has no ground starts on the line of the words above`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person } = await stageWith(cleanUp, cards, width);
      await person.press("Settings");
      const startsOf = (selector: string, first: string): Promise<number[]> =>
        person.look(
          (root, [all, inside]) =>
            [...root.querySelectorAll(all)]
              .filter((one) => one.checkVisibility())
              .map((one) => (one.querySelector(inside) ?? one).getBoundingClientRect().x),
          [selector, first] as const,
        );
      const [line = 0] = await startsOf(".settings-list", ".row-name");
      const starts = await startsOf(
        ".settings-body > .quiet-button, .settings-acts > *, .tools",
        ".icon, span",
      );
      assert.ok(starts.length > 3);
      assert.deepEqual(
        starts.filter((start) => Math.abs(start - line) > 0.5),
        [],
      );
    },
  );
}

test("the first tool on a phone is as large to touch as the others", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person } = await stageWith(cleanUp, cards, 390);
  const [width, height] = await person.look((root) => {
    const box = root.querySelector(".tools button")?.getBoundingClientRect();
    return [box?.width ?? 0, box?.height ?? 0] as const;
  });
  assert.ok(width >= 43.9 && height >= 43.9, `${width} x ${height}`);
});

for (const lines of [1, 2, 3]) {
  test(
    `number and sign stand on the first line of a question of ${lines} lines`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const question = Array(lines).fill("Which layout should this page use").join(" ");
      const { person } = await asked(cleanUp, "choose", {
        "steps[0].questions[0].question": question,
      });
      const seen = await person.look((root) => {
        const rowsOf = (selector: string): DOMRect[] => {
          const range = document.createRange();
          range.selectNodeContents(root.querySelector(selector) ?? root);
          return [...range.getClientRects()];
        };
        const middle = ({ top, bottom }: DOMRect): number => (top + bottom) / 2;
        const title = rowsOf(".request-title");
        const signs = [...root.querySelectorAll(".desk .presence svg")]
          .filter((one) => one.checkVisibility())
          .map((one) => one.getBoundingClientRect());
        return {
          lines: title.length,
          first: title.slice(0, 1).map(({ top, bottom }) => ({ top, bottom })),
          middles: [...rowsOf(".request-place"), ...signs].map(middle),
        };
      });
      const { top = 0, bottom = 0 } = seen.first[0] ?? {};
      assert.equal(seen.lines, lines);
      assert.equal(seen.middles.length, 2, "a number and a sign");
      assert.ok(spread(seen.middles) <= 1, seen.middles.join());
      assert.ok(seen.middles.every((middle) => middle > top && middle < bottom));
    },
  );
}

test("the count of steps stands on the baseline of a title of one line", inBrowser, async () => {
  const apart: number[] = [];
  for (const one of requests) {
    await using cleanUp = new AsyncDisposableStack();
    const { person } = await asked(cleanUp, one);
    const baselines = await person.look((root) => {
      const isSeen = (selector: string): boolean =>
        root.querySelector(selector)?.checkVisibility() === true;
      if (isSeen(".request-about") || !isSeen(".request-place")) {
        return [];
      }
      return [".request-title", ".request-place"].map((selector) => {
        const probe = document.createElement("i");
        probe.style.display = "inline-block";
        root.querySelector(selector)?.append(probe);
        const { bottom } = probe.getBoundingClientRect();
        probe.remove();
        return bottom;
      });
    });
    if (baselines.length > 0) {
      apart.push(spread(baselines));
    }
  }
  assert.ok(apart.length > 0);
  assert.ok(Math.max(...apart) <= 0.5, apart.join());
});
