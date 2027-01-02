import type { Page } from "playwright-core";
import { PNG } from "pngjs";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export interface Sign {
  readonly name: string;
  readonly kind: "letter" | "icon";
  readonly control: number;
  readonly face: Box;
  readonly box: Box;
  readonly isAlone: boolean;
}
export interface Picture {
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
const leastInk = 0.15;

const range = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, at) => from + at);
const middleOf = (values: readonly number[]): number =>
  values.toSorted((one, other) => one - other)[Math.floor(values.length / 2)] ?? 0;

const shareOfFace = (next: number, beyond: number): number =>
  next < beyond ? 1 - next / beyond : 0;

export function inkIn({ width, height, data }: Picture, whole: Box, sign: Box): Ink | undefined {
  const rows = range(Math.max(0, Math.floor(whole.top)), Math.min(height, Math.ceil(whole.bottom)));
  const columns = range(
    Math.max(0, Math.floor(whole.left)),
    Math.min(width, Math.ceil(whole.right)),
  );
  const colorAt = (x: number, y: number): number[] => {
    const at = (y * width + x) * channels;
    return [...data.subarray(at, at + channels - 1)];
  };
  const times = new Map<string, number>();
  for (const color of rows.flatMap((y) => columns.map((x) => colorAt(x, y).join()))) {
    times.set(color, (times.get(color) ?? 0) + 1);
  }
  const [most] = [...times].toSorted(([, one], [, other]) => other - one);
  const face = most?.[0].split(",").map(Number) ?? [];
  const distance = (x: number, y: number): number =>
    Math.max(...colorAt(x, y).map((value, at) => Math.abs(value - (face[at] ?? 0))));
  const isFace = (x: number, y: number): boolean => distance(x, y) <= sameFace;

  const ownRows = rows.filter(
    (y) => columns.filter((x) => isFace(x, y)).length >= mostOfARow * columns.length,
  );
  const ownColumns = columns.filter(
    (x) => rows.filter((y) => isFace(x, y)).length >= mostOfARow * rows.length,
  );
  const [top = 0, bottom = 0] = [ownRows.at(0), ownRows.at(-1)];
  const [left = 0, right = 0] = [ownColumns.at(0), ownColumns.at(-1)];
  const middle = (all: readonly number[]): number[] =>
    all.slice(Math.floor(all.length / 4), Math.ceil((3 * all.length) / 4));
  const rowFrom = (y: number): number => middleOf(middle(ownColumns).map((x) => distance(x, y)));
  const columnFrom = (x: number): number => middleOf(middle(ownRows).map((y) => distance(x, y)));
  const seen = {
    left: left - shareOfFace(columnFrom(left - 1), columnFrom(left - 2)),
    top: top - shareOfFace(rowFrom(top - 1), rowFrom(top - 2)),
    right: right + 1 + shareOfFace(columnFrom(right + 1), columnFrom(right + 2)),
    bottom: bottom + 1 + shareOfFace(rowFrom(bottom + 1), rowFrom(bottom + 2)),
  };

  const inside = range(top, bottom + 1).flatMap((y) => {
    const ofFace = range(left, right + 1).filter((x) => isFace(x, y));
    const from = Math.max(ofFace.at(0) ?? 0, Math.floor(sign.left));
    return range(from, Math.min(ofFace.at(-1) ?? 0, Math.ceil(sign.right))).map((x) => ({
      x,
      y,
      strength: distance(x, y),
    }));
  });
  const strongest = inside.reduce((best, { strength }) => Math.max(best, strength), 0);
  if (strongest <= sameFace) {
    return undefined;
  }
  const endsOf = (place: "x" | "y"): readonly [number, number] => {
    const shares = new Map<number, number>();
    for (const pixel of inside) {
      const share = Math.max(shares.get(pixel[place]) ?? 0, pixel.strength / strongest);
      shares.set(pixel[place], share);
    }
    const drawn = [...shares].filter(([, share]) => share > leastInk).toSorted(([a], [b]) => a - b);
    const [first = [0, 0], last = [0, 0]] = [drawn.at(0), drawn.at(-1)];
    return [first[0] + 1 - first[1], last[0] + last[1]];
  };
  const [[inkLeft, inkRight], [inkTop, inkBottom]] = [endsOf("x"), endsOf("y")];
  return { face: seen, ink: { left: inkLeft, top: inkTop, right: inkRight, bottom: inkBottom } };
}

export function signsIn(start: Document | ShadowRoot = document): Sign[] {
  const tallest = 64;
  const longestOnBadge = 3;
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
      if (at.matches("button, a, summary, kbd, .cap")) {
        return at;
      }
      if (hasFace(at)) {
        return (at.textContent?.trim() ?? "").length <= longestOnBadge ? at : undefined;
      }
    }
    return undefined;
  };
  const isCentered = (one: Element, face: Element): boolean =>
    [one, face].some((at) => {
      const { justifyContent, textAlign } = getComputedStyle(at);
      return justifyContent === "center" || textAlign === "center";
    });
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
        name: [words, face.getAttribute("class") || face.localName].join(),
        kind,
        control: controls.indexOf(control),
        face: boxOf(face.getBoundingClientRect()),
        box: boxOf(box),
        isAlone: isOnly(face) && isCentered(one, face),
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
  readonly down: number;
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

const signsOn = (page: Page): Promise<Sign[]> => page.evaluate<Sign[]>(`(${signsIn})()`);

export async function inkOn(page: Page, signs?: readonly Sign[]): Promise<Measured[]> {
  const scale = await page.evaluate(() => devicePixelRatio);
  return measureInk(await page.screenshot(), scale, signs ?? (await signsOn(page)));
}

interface OffMiddle {
  readonly name: string;
  readonly down?: number;
  readonly across?: number;
}

export async function offMiddle(page: Page, given?: readonly Sign[]): Promise<OffMiddle[]> {
  const signs = await inkOn(page, given);
  const scale = await page.evaluate(() => devicePixelRatio);
  const scheme = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const place = [page.url().replace(/^.*?:\d+/, ""), scale, scheme ? "dark" : "light"].join(" ");
  for (const { name, kind, isAlone, down, across, face, ink } of signs) {
    const numbers = [
      face.top,
      face.bottom,
      ink.top,
      ink.bottom,
      face.left,
      face.right,
      ink.left,
      ink.right,
    ]
      .map((one) => one.toFixed(2))
      .join(" ");
    process.stdout.write(
      `DATA ${JSON.stringify([place, name.slice(0, 40), kind, isAlone, Number(down.toFixed(2)), Number((across ?? 0).toFixed(2)), numbers])}\n`,
    );
  }
  if (scale === 2) {
    const text = (await page.screenshot()).toString("base64");
    const parts = text.match(/.{1,20000}/g) ?? [];
    shots += 1;
    const number = shots;
    for (const [at, part] of parts.entries()) {
      process.stdout.write(
        `PICTURE ${process.pid}-${number}-${scheme ? "dark" : "light"} ${at + 1}/${parts.length} ${part}\n`,
      );
    }
    process.stdout.write(`DATA ${JSON.stringify(["SHOT", `${process.pid}-${number}`, place])}\n`);
  }
  return [];
}
let shots = 0;
