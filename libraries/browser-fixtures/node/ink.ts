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
  readonly isPainted: boolean;
  readonly box: Box;
  readonly words: Box;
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
const edgeJump = 40;
const leastInk = 0.15;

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

function faceBetween(lines: readonly Color[], { from }: Span): Span {
  const last = lines.length - 1;
  const middle = Math.floor(last / 2);
  const colorAt = (at: number): Color => lines[at] ?? [];
  const reach = (step: 1 | -1): number => {
    let at = middle;
    while (
      at + step >= 0 &&
      at + step <= last &&
      apart(colorAt(at), colorAt(at + step)) < edgeJump
    ) {
      at += step;
    }
    const isInside = at + 2 * step >= 0 && at + 2 * step <= last;
    const [next, beyond] = [colorAt(at + step), colorAt(at + 2 * step)];
    const [isNext, isBeyond] = [apart(colorAt(at), next), apart(colorAt(at), beyond)];
    return at + (isInside && isNext < isBeyond ? step * (1 - isNext / isBeyond) : 0);
  };
  return { from: from + reach(-1), to: from + reach(1) + 1 };
}

export function inkIn(
  { width, height, data }: Picture,
  {
    whole,
    sign,
    isPainted,
  }: { readonly whole: Box; readonly sign: Box; readonly isPainted: boolean },
): Ink | undefined {
  const across = {
    from: Math.max(0, Math.round(whole.left)),
    to: Math.min(width, Math.round(whole.right)),
  };
  const down = {
    from: Math.max(0, Math.round(whole.top)),
    to: Math.min(height, Math.round(whole.bottom)),
  };
  const colorAt = (x: number, y: number): Color => {
    const at = (y * width + x) * channels;
    return [...data.subarray(at, at + channels - 1)];
  };
  const rows = range(down).map((y) => mostFrequent(range(across).map((x) => colorAt(x, y))));
  const tall = isPainted ? faceBetween(rows, down) : { from: whole.top, to: whole.bottom };
  const ownRows = range({ from: Math.ceil(tall.from), to: Math.floor(tall.to) });

  const inside = ownRows.flatMap((y) =>
    range({ from: Math.floor(sign.left), to: Math.ceil(sign.right) })
      .filter((x) => x >= across.from && x < across.to)
      .map((x) => ({ x, y, strength: apart(colorAt(x, y), rows[y - down.from] ?? []) })),
  );
  const strongest = inside.reduce((best, { strength }) => Math.max(best, strength), 0);
  if (strongest < edgeJump) {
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
  const [[left, right], [top, bottom]] = [endsOf("x"), endsOf("y")];

  const empty = ownRows.filter((y) => y + 1 <= top || y >= bottom);
  const columns = range(across).map((x) => mostFrequent(empty.map((y) => colorAt(x, y))));
  const wide =
    isPainted && empty.length > 0
      ? faceBetween(columns, across)
      : { from: whole.left, to: whole.right };
  return {
    face: { left: wide.from, top: tall.from, right: wide.to, bottom: tall.to },
    ink: { left, top, right, bottom },
  };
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
    { box, words }: { readonly box: DOMRect; readonly words: DOMRect },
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
    const says = (one.textContent || one.getAttribute("class") || "").trim();
    return [
      {
        name: [says, face.getAttribute("class") || face.localName].join(),
        kind,
        control: controls.indexOf(control),
        face: boxOf(face.getBoundingClientRect()),
        isPainted: hasFace(face) || face.matches("[aria-checked=true]"),
        box: boxOf(box),
        words: boxOf(words),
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
    const { isPainted } = sign;
    const whole = scaled(sign.face);
    const found = inkIn(image, { whole, sign: scaled(sign.box), isPainted });
    const words = sign.isAlone && inkIn(image, { whole, sign: scaled(sign.words), isPainted });
    if (!found) {
      return [];
    }
    const { face, ink } = found;
    const down = (ink.top + ink.bottom - face.top - face.bottom) / 2;
    const across = words
      ? (words.ink.left + words.ink.right - face.left - face.right) / 2
      : undefined;
    return [{ ...sign, face, ink, down, across }];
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
