import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "playwright-core";

import { type Loop, openLoop } from "../fixtures/loop.ts";
import { servePages } from "../fixtures/pages.ts";
import { type Person, personAt } from "../fixtures/person.ts";
import type { Point } from "../fixtures/places.ts";

export { inBrowser } from "../fixtures/stage.ts";
export { valueAtLast } from "../fixtures/value-at-last.ts";

interface Scenario extends Loop {
  readonly page: Page;
  readonly person: Person;
}
interface Size {
  readonly width: number;
  readonly height: number;
}

export const pageIn = (folder: string): string =>
  readFileSync(join(folder, "fixtures", "page.html"), "utf8");

/** Opens a page with a tool and an agent of its own. The page may come from any local server. */
export async function openScenario(
  cleanUp: AsyncDisposableStack,
  url: string,
  size: Size = { width: 1280, height: 800 },
): Promise<Scenario> {
  const loop = await openLoop(cleanUp);
  const page = await loop.open(url);
  await page.setViewportSize(size);
  return { ...loop, page, person: await personAt(page) };
}
export async function openPageIn(
  cleanUp: AsyncDisposableStack,
  folder: string,
  size?: Size,
): Promise<Scenario> {
  const site = await servePages(cleanUp, { "/scenario": pageIn(folder) });
  return openScenario(cleanUp, `${site}/scenario`, size);
}

export async function commentAt(
  { page, person }: Pick<Scenario, "page" | "person">,
  { x, y }: Point,
  words: string,
): Promise<void> {
  await person.press("Point");
  await person.mark(x, y);
  await person.write(words);
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  await person.seesNoLonger("Sending");
}

export const markOn = (person: Person): Promise<Point | undefined> =>
  person.look((root) => {
    const path = [...root.querySelectorAll(".marks .line path")].find(
      (one) => one.getAttribute("d") !== "" && one.getClientRects().length > 0,
    );
    const box = path?.getBoundingClientRect();
    return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
const isWithin = (most: number, one: Point | undefined, other: Point): boolean =>
  one !== undefined && Math.hypot(one.x - other.x, one.y - other.y) <= most;
export const isMarkAt = async (person: Person, wanted: Point, most = 2): Promise<boolean> =>
  isWithin(most, await markOn(person), wanted);
