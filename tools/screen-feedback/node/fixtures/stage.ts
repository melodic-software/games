import assert from "node:assert/strict";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { type Loop, openLoop, openLoopOfNewPerson } from "./loop.ts";
import { type Person, personAt } from "./person.ts";
import type { Point } from "./places.ts";

export const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
export interface Stage {
  readonly page: Page;
  readonly person: Person;
  readonly ask: Loop["ask"];
}
const narrow = 480;
export const openLoopFor = (width = narrow): ((cleanUp: AsyncDisposableStack) => Promise<Loop>) =>
  width < narrow ? openLoopOfNewPerson : openLoop;
export async function stageWith(
  cleanUp: AsyncDisposableStack,
  body: string,
  width?: number,
): Promise<Stage> {
  const { open, ask } = await openLoopFor(width)(cleanUp);
  const page = await open("/next");
  if (width !== undefined) {
    await page.setViewportSize({ width, height: 800 });
    await page.reload();
  }
  await page.evaluate((html) => {
    document.body.innerHTML = html;
  }, body);
  return { page, person: await personAt(page), ask };
}

export async function middle(page: Page, selector: string): Promise<Point> {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, selector);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
const shapes = ["Rectangle", "Ellipse"];
export async function pressTool(person: Person, name: string): Promise<void> {
  const inRow = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".tool-group > .tool")]
      .filter((key) => key.checkVisibility())
      .map((key) => key.ariaLabel),
  );
  if (shapes.includes(name) && !inRow.includes(name)) {
    await person.press("Other shapes");
  }
  await person.press(name);
}
export async function pressInSettings(person: Person, name: string): Promise<void> {
  await person.press("Settings");
  await person.press(name);
}
export async function useTool(page: Page, person: Person, name: string): Promise<void> {
  await pressTool(person, name);
  await page.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
}

export const lockTool = (ask: Loop["ask"]): Promise<unknown> =>
  ask({ word: "set", scope: "user", name: "toolLock", value: true });

export const standAtMark = (ask: Loop["ask"]): Promise<unknown> =>
  ask({ word: "set", scope: "user", name: "windows.conversation", value: { place: "mark" } });

export async function comment(page: Page, person: Person, selector: string): Promise<void> {
  await useTool(page, person, "Point");
  const { x, y } = await middle(page, selector);
  await person.mark(x, y);
  await person.write("Here");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  await person.isOff("Point");
}

export const cards = `<h1>Bays</h1><section id="bays"><p id="north">North</p><p id="south">South</p></section>`;
