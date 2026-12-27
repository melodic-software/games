import { wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";
import type { Page } from "playwright-core";

import type { PageSteps, Place } from "./generated/page-steps.ts";
import { firstRepeated } from "./repeated.ts";

export type Step = PageSteps["steps"][number];
type Point = { x: number; y: number };

const tapMilliseconds = 80;
const dragMoves = 20;
const dragMoveMilliseconds = 16;

/** The one rule about steps that a JSON Schema cannot express. */
export function refuseRepeatedNames(steps: readonly Step[]): void {
  const repeated = firstRepeated(steps.flatMap(({ picture }) => picture ?? []));
  if (repeated) {
    throw wrongRequest(`The steps save two pictures called "${repeated}". Give each its own name.`);
  }
}

export const savesPictures = (steps: readonly Step[]): boolean =>
  steps.some(({ picture }) => picture);

async function locate(page: Page, place: Place): Promise<Point> {
  if (Array.isArray(place)) {
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    return { x: place[0] * width, y: place[1] * height };
  }
  const element = page.locator(place);
  await element.scrollIntoViewIfNeeded();
  const box = await element.boundingBox();
  if (!box) {
    throw new Error(`${place} cannot be seen on the page.`);
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function click(page: Page, place: Place): Promise<void> {
  if (typeof place === "string") {
    return page.locator(place).click({ delay: tapMilliseconds });
  }
  const { x, y } = await locate(page, place);
  await page.mouse.click(x, y, { delay: tapMilliseconds });
}

async function drag(page: Page, from: Place, to: Place): Promise<void> {
  const start = await locate(page, from);
  const end = await locate(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let move = 1; move <= dragMoves; move++) {
    const share = move / dragMoves;
    await page.mouse.move(start.x + (end.x - start.x) * share, start.y + (end.y - start.y) * share);
    await page.waitForTimeout(dragMoveMilliseconds);
  }
  await page.mouse.up();
}

/** The format allows exactly one action in each step. */
export async function performStep(
  page: Page,
  { press, hold, click: clicked, drag: dragged, type, wait, waitFor, picture }: Step,
  savePicture: (name: string) => Promise<void>,
): Promise<void> {
  if (press !== undefined) {
    await page.keyboard.press(press, { delay: tapMilliseconds });
  }
  if (hold) {
    await page.keyboard.press(hold.key, { delay: hold.milliseconds });
  }
  if (clicked) {
    await click(page, clicked);
  }
  if (dragged) {
    await drag(page, dragged.from, dragged.to);
  }
  if (type !== undefined) {
    await page.keyboard.type(type);
  }
  if (wait !== undefined) {
    await page.waitForTimeout(wait);
  }
  if (waitFor !== undefined) {
    await page.locator(waitFor).first().waitFor();
  }
  if (picture !== undefined) {
    await savePicture(picture);
  }
}
