import type { Page } from "playwright-core";
import { PNG } from "pngjs";

import { contrast, type Color as Rgb, colorAt as rgbAt } from "./contrast.ts";
import { pictureOf } from "./picture-of-page.ts";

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
  readonly words: Box;
  readonly isAlone: boolean;
  readonly hasOtherRows: boolean;
}
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

const channels = 4;
const leastContrast = 40;
const leastInk = 0.15;
const beside = 2;

type Color = readonly number[];
interface Span {
  readonly from: number;
  readonly to: number;
}
const range = ({ from, to }: Span): number[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, at) => from + at);
const apart = (one: Color, other: Color): number =>
  Math.max(...one.map((value, at) => Math.abs(value - (other[at] ?? 0))));

function mostFrequent(colors: readonly Color[]): Color {
  const times = new Map<string, number>();
  for (const color of colors) {
    times.set(color.join(), (times.get(color.join()) ?? 0) + 1);
  }
  const [most] = [...times].reduce((best, one) => (one[1] > best[1] ? one : best), ["", 0]);
  return most.split(",").map(Number);
}
const closest = (colors: readonly Color[], to: Color): Color =>
  colors.reduce(
    (best, color) => (apart(color, to) < apart(best, to) ? color : best),
    colors[0] ?? to,
  );

function strongestRun(shares: readonly number[]): Span {
  const top = shares.indexOf(Math.max(...shares));
  const reach = (step: 1 | -1): number => {
    let at = top;
    while ((shares[at + step] ?? 0) > leastInk) {
      at += step;
    }
    return at;
  };
  return { from: reach(-1), to: reach(1) };
}
const wholeRun = (shares: readonly number[]): Span => ({
  from: shares.findIndex((share) => share > leastInk),
  to: shares.findLastIndex((share) => share > leastInk),
});

export function inkIn(
  { width, height, data }: Picture,
  { face, sign, isLetter }: { readonly face: Box; readonly sign: Box; readonly isLetter: boolean },
): Box | undefined {
  const colorAt = (x: number, y: number): Color => {
    const at = (y * width + x) * channels;
    return [...data.subarray(at, at + channels - 1)];
  };
  const columns = range({
    from: Math.max(0, Math.ceil(face.left), Math.floor(sign.left)),
    to: Math.min(
      width,
      Math.floor(face.right),
      isLetter ? Math.floor(sign.right) : Math.ceil(sign.right),
    ),
  });
  const rows = range({
    from: Math.max(0, Math.ceil(face.top), Math.floor(sign.top)),
    to: Math.min(height, Math.floor(face.bottom), Math.ceil(sign.bottom)),
  });
  const wider = range({
    from: Math.max(0, Math.ceil(face.left), Math.floor(sign.left) - beside),
    to: Math.min(width, Math.floor(face.right), Math.ceil(sign.right) + beside),
  });
  const lines = rows.map((y) => wider.map((x) => colorAt(x, y)));
  const usual = mostFrequent(lines.flat());
  const grounds = lines.map((line) => closest(line, usual));
  const strengths = rows.map((y, at) =>
    columns.map((x) => apart(colorAt(x, y), grounds[at] ?? usual)),
  );
  const strongest = Math.max(0, ...strengths.flat());
  if (strongest < leastContrast) {
    return undefined;
  }
  const down = strengths.map((line) => Math.max(...line) / strongest);
  const tall = isLetter ? strongestRun(down) : wholeRun(down);
  const own = strengths.slice(tall.from, tall.to + 1);
  const across = columns.map((_, at) => Math.max(...own.map((line) => line[at] ?? 0)) / strongest);
  const wide = wholeRun(across);
  const endsOf = (places: readonly number[], shares: readonly number[], { from, to }: Span) => [
    (places[from] ?? 0) + 1 - (shares[from] ?? 0),
    (places[to] ?? 0) + (shares[to] ?? 0),
  ];
  const [top = 0, bottom = 0] = endsOf(rows, down, tall);
  const [left = 0, right = 0] = endsOf(columns, across, wide);
  return { left, top, right, bottom };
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
    /transparent|^$|rgba\([^)]*,\s*0\)|\/\s*0%?\)/.test(color);
  const hasFace = (one: Element): boolean => {
    const { backgroundColor, boxShadow } = getComputedStyle(one);
    return !isClear(backgroundColor) || boxShadow.includes("inset");
  };
  const faceOf = (one: Element): Element | undefined => {
    for (let at: Element | null = one; at; at = at.parentElement) {
      if (at.matches("button, a, summary, kbd, .button")) {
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
  const insetsOf = (one: Element): Box[] => {
    const { boxShadow, borderTopWidth, borderBottomWidth, borderLeftWidth, borderRightWidth } =
      getComputedStyle(one);
    const [top = 0, bottom = 0, left = 0, right = 0] = [
      borderTopWidth,
      borderBottomWidth,
      borderLeftWidth,
      borderRightWidth,
    ].map(Number.parseFloat);
    const shadows = boxShadow.split(/,(?![^(]*\))/).flatMap((shadow) => {
      const [x = 0, y = 0, blur = 0, spread = 0] = (
        shadow.replace(/\w+\(.*?\)/, "").match(/-?[\d.]+(?=px)/g) ?? []
      ).map(Number);
      const isEdge = shadow.includes("inset") && blur === 0 && !isClear(shadow);
      return isEdge
        ? [{ left: spread + x, top: spread + y, right: spread - x, bottom: spread - y }]
        : [];
    });
    return [{ left: 0, top: 0, right: 0, bottom: 0 }, ...shadows].map((edge) => ({
      left: left + edge.left,
      top: top + edge.top,
      right: right + edge.right,
      bottom: bottom + edge.bottom,
    }));
  };
  const visibleFaceOf = (face: Element): Box => {
    const slides = face.ariaChecked === "true" && !hasFace(face);
    const painted = (slides && face.parentElement?.querySelector(".radio-group-thumb")) || face;
    const { left, top, right, bottom } = painted.getBoundingClientRect();
    const insets = insetsOf(painted);
    const snapped = (edge: number): number =>
      Math.round(edge * devicePixelRatio) / devicePixelRatio;
    return {
      left: snapped(left) + Math.max(...insets.map((edge) => edge.left)),
      top: snapped(top) + Math.max(...insets.map((edge) => edge.top)),
      right: snapped(right) - Math.max(...insets.map((edge) => edge.right)),
      bottom: snapped(bottom) - Math.max(...insets.map((edge) => edge.bottom)),
    };
  };
  const isSeen = (one: Element, { left, top, right, bottom }: DOMRect): boolean => {
    const root = one.getRootNode() as Document | ShadowRoot;
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const front = root.elementFromPoint(x, y);
    const isScrolledAway = (holder: Element | null): boolean => {
      if (!holder) {
        return false;
      }
      const edge = holder.getBoundingClientRect();
      const isOutside = x < edge.left || x > edge.right || y < edge.top || y > edge.bottom;
      return (
        (isOutside && getComputedStyle(holder).overflowY !== "visible") ||
        isScrolledAway(holder.parentElement)
      );
    };
    return (
      right > left &&
      !isScrolledAway(one.parentElement) &&
      one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      front !== null &&
      (front.contains(one) || one.contains(front))
    );
  };
  const signOn = (
    one: Element,
    { box, words }: { readonly box: DOMRect; readonly words: DOMRect },
    kind: "letter" | "icon",
    isOnly: (face: Element) => boolean,
  ) => {
    const face = faceOf(one);
    const isLink = face && getComputedStyle(face).textDecorationLine.includes("underline");
    const isUnchosen = face?.ariaChecked === "false" && !hasFace(face);
    const hasOtherRows = (): boolean =>
      [...(face?.querySelectorAll("*") ?? [])].some((other) => {
        const { top, bottom, width } = other.getBoundingClientRect();
        return width > 0 && bottom > top && (bottom <= box.top || top >= box.bottom);
      });
    if (!face || isLink || isUnchosen || !isSeen(one, box) || face.clientHeight > tallest) {
      return [];
    }
    const isInRows = hasOtherRows();
    if (isInRows && (face.querySelector("svg") || !isCentered(one, face))) {
      return [];
    }
    const control = face.closest("button, label, a, summary") ?? face;
    if (!controls.includes(control)) {
      controls.push(control);
    }
    const says = (one.textContent || one.getAttribute("class") || "").trim();
    return [
      {
        name: [says, face.getAttribute("class") || face.localName].join(),
        kind,
        control: controls.indexOf(control),
        face: visibleFaceOf(face),
        box: boxOf(box),
        words: boxOf(words),
        isAlone: isOnly(face) && isCentered(one, face),
        hasOtherRows: isInRows,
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
        const box = range.getBoundingClientRect();
        range.selectNodeContents(text);
        const places = { box, words: range.getBoundingClientRect() };
        const isOnly = (face: Element): boolean =>
          face.textContent?.trim() === words.trim() && face.querySelector("svg") === null;
        letters.push(...signOn(text.parentElement, places, "letter", isOnly));
      }
    }
    const icons = [...root.querySelectorAll("svg.icon")].flatMap((one) => {
      const box = one.getBoundingClientRect();
      return signOn(one, { box, words: box }, "icon", (face) => face.textContent?.trim() === "");
    });
    return [...letters, ...icons];
  });
}

export interface Measured extends Sign {
  readonly ink: Box;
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
    const isLetter = sign.kind === "letter";
    const ink = inkIn(image, { face, sign: scaled(sign.box), isLetter });
    const words = sign.isAlone && inkIn(image, { face, sign: scaled(sign.words), isLetter: false });
    if (!ink) {
      return [];
    }
    const down = (ink.top + ink.bottom - face.top - face.bottom) / 2;
    const across = words ? (words.left + words.right - face.left - face.right) / 2 : undefined;
    return [{ ...sign, face, ink, down, across }];
  });
}

const signsOn = (page: Page): Promise<Sign[]> => page.evaluate<Sign[]>(`(${signsIn})()`);

export async function inkOn(page: Page, signs?: readonly Sign[]): Promise<Measured[]> {
  const scale = await page.evaluate(async () => {
    await document.fonts.ready;
    return devicePixelRatio;
  });
  const places = signs ?? (await signsOn(page));
  return measureInk(await pictureOf(page), scale, places);
}

interface Faint {
  readonly name: string;
  readonly contrast: number;
}
const leastOfIcon = 3;

/** The drawings of which not one pixel stands out enough from what is around it. */
export async function faintIcons(page: Page, given?: readonly Sign[]): Promise<Faint[]> {
  const scale = await page.evaluate(() => devicePixelRatio);
  const signs = (given ?? (await signsOn(page))).filter(({ kind }) => kind === "icon");
  if (signs.length === 0) {
    throw new Error("No drawing is seen.");
  }
  const picture = PNG.sync.read(Buffer.from(await pictureOf(page)));
  return signs.flatMap(({ name, box }) => {
    const across = range({ from: Math.floor(box.left * scale), to: Math.ceil(box.right * scale) });
    const down = range({ from: Math.floor(box.top * scale), to: Math.ceil(box.bottom * scale) });
    const colors = down.flatMap((y) => across.map((x) => rgbAt(picture, x, y)));
    const [red = 0, green = 0, blue = 0] = mostFrequent(colors);
    const ground: Rgb = [red, green, blue];
    const best = Math.max(...colors.map((color) => contrast(color, ground)));
    return best < leastOfIcon ? [{ name, contrast: Math.round(best * 10) / 10 }] : [];
  });
}

const most = { stray: 1.5, mean: 0.75 };
const fewestForMean = 5;

interface OffMiddle {
  readonly name: string;
  readonly down?: number;
  readonly across?: number;
  readonly rows?: number;
}
const rounded = (pixels: number): number => Math.round(pixels * 10) / 10;

function rowsOffMiddle(signs: readonly Measured[]): OffMiddle[] {
  const controls = Map.groupBy(
    signs.filter(({ hasOtherRows }) => hasOtherRows),
    ({ control }) => control,
  );
  return [...controls.values()].flatMap((rows) => {
    const [first] = rows;
    if (!first || rows.length === 1) {
      return [];
    }
    const top = Math.min(...rows.map(({ ink }) => ink.top));
    const bottom = Math.max(...rows.map(({ ink }) => ink.bottom));
    const down = (top + bottom - first.face.top - first.face.bottom) / 2;
    return Math.abs(down) > most.stray ? [{ name: first.name, rows: rounded(down) }] : [];
  });
}

export async function offMiddle(page: Page, given?: readonly Sign[]): Promise<OffMiddle[]> {
  const all = await inkOn(page, given);
  if (all.length === 0) {
    throw new Error("Nothing was measured: no letter or drawing is seen.");
  }
  const signs = all.filter(({ hasOtherRows }) => !hasOtherRows);
  const far = signs.flatMap(({ name, down, across = 0 }) =>
    Math.max(Math.abs(down), Math.abs(across)) > most.stray
      ? [{ name, down: rounded(down), across: rounded(across) }]
      : [],
  );
  const mean = signs.reduce((sum, { down }) => sum + down, 0) / signs.length;
  return signs.length < fewestForMean || Math.abs(mean) <= most.mean
    ? [...far, ...rowsOffMiddle(all)]
    : [{ name: "mean", down: rounded(mean) }, ...far, ...rowsOffMiddle(all)];
}
