import type { Frame, Page } from "playwright-core";

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Place {
  readonly name: string;
  readonly path: string;
  thing(page: Page): Promise<Point>;
  other(page: Page): Promise<Point>;
  readonly about: RegExp;
  readonly heardOfMark: readonly string[];
  document(page: Page): Frame;
}

const middleOf = async (document: Frame, selector: string): Promise<Point> => {
  const box = await document.locator(selector).first().boundingBox();
  if (!box) {
    throw new Error(`${selector} is not on the page.`);
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const inner = (page: Page): Frame => page.frames().at(-1) ?? page.mainFrame();

export const onPage: Place = {
  name: "on a page",
  path: "/page",
  thing: (page) => middleOf(page.mainFrame(), "#save"),
  other: (page) => middleOf(page.mainFrame(), "h1"),
  about: /^#save, "\[Save\]"$/,
  heardOfMark: [],
  document: (page) => page.mainFrame(),
};
export const inPrototype: Place = {
  name: "in a prototype in a sandboxed frame",
  path: "/prototype",
  thing: (page) => middleOf(inner(page), "#save"),
  other: (page) => middleOf(inner(page), "h1"),
  about: /^#save, "\[Save\]", in the frame #design$/,
  heardOfMark: ["pointerdown button", "mousedown button", "click button"],
  document: inner,
};
export const inGame: Place = {
  name: "in a game on a canvas",
  path: "/game",
  thing: async () => ({ x: 400, y: 300 }),
  other: async () => ({ x: 200, y: 560 }),
  about: /^a point in #game$/,
  heardOfMark: [],
  document: (page) => page.mainFrame(),
};
/** The first one also has the journeys that are the same everywhere. */
export const places: readonly Place[] = [onPage, inPrototype, inGame];

export async function heardBy(page: Page): Promise<string[]> {
  const all = await Promise.all(
    page.frames().map((frame) => {
      const heard = frame.evaluate(() => (Reflect.get(globalThis, "heard") ?? []) as string[]);
      return frame === page.mainFrame() ? heard : heard.catch(() => []);
    }),
  );
  return all.flat();
}

export const forgeSend = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const send = { key: "Enter", code: "Enter", ctrlKey: true, bubbles: true, composed: true };
    const host = document.querySelector("[data-screen-feedback]");
    host?.dispatchEvent(new KeyboardEvent("keydown", send));
  });
