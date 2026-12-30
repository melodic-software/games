import type { Frame, Page } from "playwright-core";

export interface Point {
  readonly x: number;
  readonly y: number;
}
/** Where a person points. All journeys go the same way in each of them. */
export interface Place {
  readonly name: string;
  readonly path: string;
  /** Something that a person would point at. */
  thing(page: Page): Promise<Point>;
  /** Something else, so that a second mark is another one. */
  other(page: Page): Promise<Point>;
  /** What the agent reads about the thing. */
  readonly about: RegExp;
  /** What a script hears that listens on the window before all others. In a srcdoc frame the tool cannot come first. */
  readonly heardOfMark: readonly string[];
  /** The document of the thing. */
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

export const places: readonly Place[] = [
  {
    name: "on a page",
    path: "/page",
    thing: (page) => middleOf(page.mainFrame(), "#save"),
    other: (page) => middleOf(page.mainFrame(), "h1"),
    about: /^#save, "\[Save\]"$/,
    heardOfMark: [],
    document: (page) => page.mainFrame(),
  },
  {
    name: "in a prototype in a sandboxed frame",
    path: "/prototype",
    thing: (page) => middleOf(inner(page), "#save"),
    other: (page) => middleOf(inner(page), "h1"),
    about: /^#save, "\[Save\]", in the frame #design$/,
    heardOfMark: ["pointerdown button", "mousedown button", "click button"],
    document: inner,
  },
  {
    name: "in a game on a canvas",
    path: "/game",
    thing: async () => ({ x: 400, y: 300 }),
    other: async () => ({ x: 200, y: 560 }),
    about: /^a point in #game$/,
    heardOfMark: [],
    document: (page) => page.mainFrame(),
  },
];

/** All that the scripts of the page and of its frames heard since they started. */
export async function heardBy(page: Page): Promise<string[]> {
  const all = await Promise.all(
    page.frames().map((frame) => {
      const heard = frame.evaluate(() => (Reflect.get(globalThis, "heard") ?? []) as string[]);
      // Why: the copy of a page that a picture is drawn from is a frame for a moment only.
      return frame === page.mainFrame() ? heard : heard.catch(() => []);
    }),
  );
  return all.flat();
}

/** A script of the page acts as if the person had pressed the keys that send. */
export const forgeSend = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const send = { key: "Enter", code: "Enter", ctrlKey: true, bubbles: true, composed: true };
    const host = document.querySelector("[data-screen-feedback]");
    host?.dispatchEvent(new KeyboardEvent("keydown", send));
  });
