import assert from "node:assert/strict";
import { test } from "node:test";

import { examples } from "../core/fixtures/changed-request.ts";
import { asked } from "./fixtures/asked.ts";
import type { Person } from "./fixtures/person.ts";
import { faultsOfRows } from "./fixtures/rows-of-controls.ts";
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

async function prepare({ page, ask }: Stage, { colorScheme = "light", textSize }: Setup) {
  await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
  if (textSize !== undefined) {
    await ask({ word: "set", scope: "user", name: "textSize", value: textSize });
  }
}
async function measure(person: Person, place: string): Promise<string[]> {
  const faults = await lastValue(() => faultsOfRows(person), []);
  return faults.map((fault) => `${place}: ${fault}`);
}

for (const [name, setup] of Object.entries(setups)) {
  const { size } = setup;
  test(`every row of controls stands in line, ${name}`, {
    ...inBrowser,
    timeout: 90_000,
  }, async () => {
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
    await person.pressByKeyboard("Customize theme");
    await person.goToKey("Shadow");
    await page.keyboard.press("ArrowRight");
    await person.pressByKeyboard("Compare");
    found.push(...(await measure(person, "themes")));
    assert.deepEqual(found, []);
  });

  test(`every row of a request stands in line, ${name}`, {
    ...inBrowser,
    timeout: 90_000,
  }, async () => {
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
