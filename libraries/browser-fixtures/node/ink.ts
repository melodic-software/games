import type { Page } from "playwright-core";
import { PNG } from "pngjs";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
/** A letter or a drawing on a control, in pixels of the page. */
export interface Sign {
  readonly name: string;
  readonly kind: "letter" | "icon";
  /** The control that it stands on, by its place among all of them. */
  readonly control: number;
  /** What it stands on: the whole box, whatever of it is painted as an edge. */
  readonly face: Box;
  readonly box: Box;
  /** Whether nothing else stands on the face. */
  readonly isAlone: boolean;
}
interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}
interface Ink {
  readonly face: Box;
  readonly ink: Box;
}

const channels = 4;
const sameFace = 3;
const mostOfARow = 0.25;

/**
 * Where the face of a control begins and ends in a picture, and where the ink of one sign on it.
 * The face is what has the most frequent color: an edge, a lip or a shadow is not a part of it.
 * All boxes are in pixels of the picture.
 */
export function inkIn({ width, height, data }: Picture, whole: Box, sign: Box): Ink | undefined {
  const [left, top] = [Math.max(0, Math.floor(whole.left)), Math.max(0, Math.floor(whole.top))];
  const [right, bottom] = [
    Math.min(width, Math.ceil(whole.right)),
    Math.min(height, Math.ceil(whole.bottom)),
  ];
  const colorAt = (x: number, y: number): number[] => {
    const at = (y * width + x) * channels;
    return [...data.subarray(at, at + channels - 1)];
  };
  const range = (from: number, to: number): number[] =>
    Array.from({ length: Math.max(0, to - from) }, (_, at) => from + at);
  const [columns, rows] = [range(left, right), range(top, bottom)];

  const times = new Map<string, number>();
  for (const y of rows) {
    for (const x of columns) {
      const color = colorAt(x, y).join();
      times.set(color, (times.get(color) ?? 0) + 1);
    }
  }
  const [most] = [...times].sort(([, one], [, other]) => other - one);
  const face = most?.[0].split(",").map(Number) ?? [];
  const distance = (x: number, y: number): number =>
    Math.max(...colorAt(x, y).map((value, at) => Math.abs(value - (face[at] ?? 0))));
  const isFace = (x: number, y: number): boolean => distance(x, y) <= sameFace;

  const faceRows = rows.filter(
    (y) => columns.filter((x) => isFace(x, y)).length >= mostOfARow * columns.length,
  );
  const faceColumns = columns.filter(
    (x) => rows.filter((y) => isFace(x, y)).length >= mostOfARow * rows.length,
  );
  const around = (ys: readonly number[], xs: readonly number[]): Box => ({
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs) + 1,
    bottom: Math.max(...ys) + 1,
  });
  const seen = around(faceRows, faceColumns);

  const inside = range(seen.top, seen.bottom).flatMap((y) => {
    const ofFace = range(seen.left, seen.right).filter((x) => isFace(x, y));
    const [first = 0, last = 0] = [ofFace.at(0), ofFace.at(-1)];
    const from = Math.max(first, Math.floor(sign.left));
    return range(from, Math.min(last, Math.ceil(sign.right))).map((x) => ({
      x,
      y,
      strength: distance(x, y),
    }));
  });
  const strongest = inside.reduce((most, { strength }) => Math.max(most, strength), 0);
  const ink = inside.filter(({ strength }) => strength > strongest / 2);
  return strongest <= sameFace
    ? undefined
    : {
        face: seen,
        ink: around(
          ink.map(({ y }) => y),
          ink.map(({ x }) => x),
        ),
      };
}

/**
 * The signs on all controls that can be seen: the first letter of each text, if it is a capital or
 * a digit, and each drawing. It runs in the page and uses nothing outside itself.
 */
export function signsIn(start: Document | ShadowRoot = document): Sign[] {
  const tallest = 64;
  const controls: Element[] = [];
  const rootsOf = (root: Document | ShadowRoot): (Document | ShadowRoot)[] => [
    root,
    ...[...root.querySelectorAll("*")].flatMap((one) =>
      one.shadowRoot ? rootsOf(one.shadowRoot) : [],
    ),
  ];
  const isClear = (color: string): boolean =>
    color === "transparent" || /(,\s*0|\/\s*0%?)\)$/.test(color);
  const hasFace = (one: Element): boolean => {
    const { backgroundColor, boxShadow } = getComputedStyle(one);
    return !isClear(backgroundColor) || boxShadow.includes("inset");
  };
  const faceOf = (one: Element): Element | undefined => {
    for (let at: Element | null = one; at; at = at.parentElement) {
      if (at.matches("button, label, a, summary") || hasFace(at)) {
        return at;
      }
    }
    return undefined;
  };
  const boxOf = ({ left, top, right, bottom }: DOMRect) => ({ left, top, right, bottom });
  const isSeen = (one: Element, { left, top, right, bottom }: DOMRect): boolean => {
    const root = one.getRootNode() as Document | ShadowRoot;
    const front = root.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return (
      right > left &&
      one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      front !== null &&
      (front.contains(one) || one.contains(front))
    );
  };
  const signOn = (
    one: Element,
    box: DOMRect,
    kind: "letter" | "icon",
    isOnly: (face: Element) => boolean,
  ) => {
    const face = faceOf(one);
    const isUnchosen = face?.ariaChecked === "false" && !hasFace(face);
    if (!face || isUnchosen || !isSeen(one, box) || face.clientHeight > tallest) {
      return [];
    }
    const control = face.closest("button, label, a, summary") ?? face;
    if (!controls.includes(control)) {
      controls.push(control);
    }
    const words = (one.textContent || one.getAttribute("class") || "").trim();
    return [
      {
        name: `${words} on ${face.getAttribute("class") || face.localName}`,
        kind,
        control: controls.indexOf(control),
        face: boxOf(face.getBoundingClientRect()),
        box: boxOf(box),
        isAlone: isOnly(face),
      },
    ];
  };
  return rootsOf(start).flatMap((root) => {
    const letters: Sign[] = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const { currentNode: text } = walk;
      const words = text.textContent ?? "";
      const at = words.search(/\S/);
      if (text.parentElement && /^[A-IK-PR-Z0-9]/.test(words.slice(at))) {
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + 1);
        const isOnly = (face: Element): boolean =>
          face.textContent?.trim() === words.trim() && face.querySelector("svg") === null;
        letters.push(
          ...signOn(text.parentElement, range.getBoundingClientRect(), "letter", isOnly),
        );
      }
    }
    const icons = [...root.querySelectorAll("svg.icon")].flatMap((one) =>
      signOn(one, one.getBoundingClientRect(), "icon", (face) => face.textContent?.trim() === ""),
    );
    return [...letters, ...icons];
  });
}

export interface Measured extends Sign, Ink {
  /** How far the middle of the ink lies below the middle of the face, in pixels of the picture. */
  readonly down: number;
  /** How far it lies to the right, if nothing else stands on the face. */
  readonly across: number | undefined;
}

export function measureInk(picture: Uint8Array, scale: number, signs: readonly Sign[]): Measured[] {
  const image = PNG.sync.read(Buffer.from(picture));
  const scaled = ({ left, top, right, bottom }: Box): Box => ({
    left: left * scale,
    top: top * scale,
    right: right * scale,
    bottom: bottom * scale,
  });
  return signs.flatMap((sign) => {
    const face = scaled(sign.face);
    const found = inkIn(image, face, sign.isAlone ? face : scaled(sign.box));
    return found
      ? [
          {
            ...sign,
            ...found,
            down: (found.ink.top + found.ink.bottom - found.face.top - found.face.bottom) / 2,
            across: sign.isAlone
              ? (found.ink.left + found.ink.right - found.face.left - found.face.right) / 2
              : undefined,
          },
        ]
      : [];
  });
}

export async function inkOn(page: Page): Promise<Measured[]> {
  const scale = await page.evaluate(() => devicePixelRatio);
  const signs = await page.evaluate<Sign[]>(`(${signsIn})()`);
  return measureInk(await page.screenshot(), scale, signs);
}
