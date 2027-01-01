import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import type { NewEvidence } from "../../core/callout.ts";
import type { Box } from "../../core/shapes.ts";
import type { WrittenCallout } from "../read-callouts.ts";
import type { Loop } from "./loop.ts";
import { type Person, personAt } from "./person.ts";
import { openLoopFor } from "./stage.ts";

export const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};
export const measured: NewEvidence = { label: "Measurement", text: "24 px high", links: [] };
export const about = (selector: string, words = `About ${selector}`): WrittenCallout => ({
  selector,
  text: words,
  recommendation: { verdict: "Change it", evidence: [measured] },
});

export interface Seen {
  readonly cards: readonly (Box & { readonly name: string })[];
  readonly badges: readonly (Box & { readonly name: string })[];
  readonly panel: Box;
  readonly count: string;
}
export const seen = (person: Person): Promise<Seen> =>
  person.look((root) => {
    const boxOf = (element: Element | null) => {
      const { x, y, width, height } = element?.getBoundingClientRect() ?? new DOMRect();
      return { x, y, width, height };
    };
    const shown = (selector: string) =>
      [...root.querySelectorAll(selector)]
        .filter((one) => one.checkVisibility({ visibilityProperty: true }))
        .map((one) => ({
          name: (one.querySelector(".callout-letter") ?? one).textContent ?? "",
          ...boxOf(one),
        }));
    const more = root.querySelector<HTMLElement>(".callouts-more");
    return {
      cards: shown(".callout"),
      badges: shown(".callout-badge"),
      panel: boxOf(root.querySelector(".desk")),
      count: more?.checkVisibility() ? (more.textContent ?? "") : "",
    };
  });
export const namesOf = (all: readonly { readonly name: string }[]): string =>
  all
    .map(({ name }) => name)
    .toSorted()
    .join("");
export const isApart = (one: Box, other: Box): boolean =>
  one.x + one.width <= other.x ||
  other.x + other.width <= one.x ||
  one.y + one.height <= other.y ||
  other.y + other.height <= one.y;

export interface Stage extends Loop {
  readonly page: Page;
  readonly person: Person;
  showCallouts(...callouts: readonly WrittenCallout[]): Promise<Awaited<ReturnType<Loop["ask"]>>>;
}
export async function stageAt(
  cleanUp: AsyncDisposableStack,
  path: string,
  size = { width: 1280, height: 720 },
): Promise<Stage> {
  const loop = await openLoopFor(size.width)(cleanUp);
  const page = await loop.open(path);
  await page.setViewportSize(size);
  const showCallouts = (...callouts: readonly WrittenCallout[]) =>
    loop.ask({ word: "callouts", callouts });
  return { ...loop, page, person: await personAt(page), showCallouts };
}
