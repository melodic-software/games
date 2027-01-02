import type { ValuePanel } from "@melodic-software/tuning-panel";
import type { Page } from "playwright-core";

import type { Adapter, PartOfPage } from "../../browser/adapter.ts";
import { bundle } from "../bundle.ts";
import { startGame } from "./canvas-game.ts";

interface World {
  readonly panel: ValuePanel;
  readonly parts: Record<string, AbortController>;
  readonly happened: string[];
  screenFeedback: Adapter;
}
let building: Promise<string> | undefined;

export async function standPanel(page: Page): Promise<void> {
  building ??= bundle("../node/fixtures/tuned-page.ts");
  await page.evaluate(await building);
}
export const removePanel = (page: Page): Promise<void> =>
  page.evaluate(() => (globalThis as unknown as World).panel.dispose());
export const turnPanelTo = (page: Page, subject: string): Promise<void> =>
  page.evaluate((to) => (globalThis as unknown as World).panel.turnTo(to), subject);
export const windNow = (page: Page): Promise<unknown> =>
  page.evaluate(() => (globalThis as unknown as World).panel.valuesOf("air").values.wind?.now);

export async function standGameWithoutValues(page: Page): Promise<void> {
  await startGame(page);
  await page.evaluate(() => {
    const world = globalThis as unknown as World;
    const { values: _, ...others } = world.screenFeedback;
    world.screenFeedback = others;
  });
}
export const removeGame = (page: Page): Promise<boolean> =>
  page.evaluate(() => Reflect.set(globalThis, "screenFeedback", undefined));

/** A part with one list, one object at the left edge, and a note of each call. */
export const standPart = (page: Page, name: string, top: number): Promise<void> =>
  page.evaluate(
    ({ id, y }) => {
      const world = globalThis as unknown as { -readonly [Key in keyof World]: World[Key] };
      world.parts ??= {};
      world.happened ??= [];
      const { happened, parts } = world;
      const over = new AbortController();
      parts[id] = over;
      const { signal } = over;
      const thing = { name: id, box: { x: 0, y, width: 200, height: 100 } };
      const isOn = (at: { x: number; y: number }): boolean =>
        at.x < 200 && at.y >= y && at.y < y + 100;
      const entry = { id, title: id, actions: [{ id: "start", title: "Start" }] };
      const part: PartOfPage = {
        signal,
        objects: {
          hitTest: (at) => (isOn(at) ? thing : undefined),
          getByName: (wanted) => (wanted === id ? thing : undefined),
        },
        lists: {
          read: () => [{ id: `list of ${id}`, title: `List of ${id}`, entries: [entry] }],
          act: () => void happened.push(`${id} started`),
        },
        pause() {
          happened.push(`${id} held`);
          return () => happened.push(`${id} went on`);
        },
        onReady: () => void happened.push(`${id} is heard`),
      };
      const announce = (): boolean =>
        dispatchEvent(new CustomEvent("screen-feedback:announce-part", { detail: part }));
      addEventListener("screen-feedback:request-parts", announce, { signal });
      announce();
    },
    { id: name, y: top },
  );
export const removePart = (page: Page, name: string): Promise<void> =>
  page.evaluate((id) => (globalThis as unknown as World).parts[id]?.abort(), name);
export const happenedIn = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => (globalThis as unknown as World).happened);
