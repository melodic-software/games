import { measureInk, signsIn } from "@melodic-software/browser-fixtures/ink.ts";
import type { Page } from "playwright-core";

import { type Box, differenceIn, type Picture } from "./acceptance-pixels.ts";
import { pictureIn } from "./acceptance-png.ts";
import type { Person } from "./person.ts";

interface Sign extends Box {
  readonly sign: string;
}
interface Words {
  readonly words: string;
  readonly size: number;
  readonly isLarge: boolean;
  readonly isOff: boolean;
  readonly front: string;
  readonly signs: readonly Sign[];
}
interface Thing extends Box {
  readonly name: string;
  readonly isOff: boolean;
}
interface Places {
  readonly width: number;
  readonly words: readonly Words[];
  readonly icons: readonly Thing[];
  readonly pins: readonly Thing[];
  readonly covered: readonly string[];
}

const hiding = {
  words: "*, ::placeholder { -webkit-text-fill-color: transparent !important; }",
  icons: "svg:not(.marks, .marks *, .lines, .lines *) { opacity: 0 !important; }",
  pins: ".pin { background: #0f0 !important; color: #0f0 !important; border-color: #0f0 !important; }",
  nothing: "",
};
function wear(root: ShadowRoot, rules: string): void {
  const own = root as ShadowRoot & { acceptance?: CSSStyleSheet };
  own.acceptance ??= new CSSStyleSheet();
  const others = root.adoptedStyleSheets.filter((sheet) => sheet !== own.acceptance);
  root.adoptedStyleSheets = [...others, own.acceptance];
  own.acceptance.replaceSync(rules && `* { transition: none !important; } ${rules}`);
}

function readPlaces(root: ShadowRoot): Places {
  const isShown = (one: Element): boolean =>
    one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    !one.closest(".unseen, [hidden]");
  const plain = ({ left, top, right, bottom }: DOMRect): Box => ({ left, top, right, bottom });
  const nameOf = (one: Element | null | undefined): string =>
    (one?.ariaLabel || one?.textContent || one?.getAttribute("class") || one?.localName || "page")
      .trim()
      .replaceAll(/\s+/g, " ")
      .slice(0, 40);
  const isOff = (one: Element): boolean =>
    one.closest(":disabled, [aria-disabled=true], [inert]") !== null;
  const around = (one: Element): Element[] => {
    const all: Element[] = [];
    for (let at = one.parentElement; at; at = at.parentElement) {
      all.push(at);
    }
    return all;
  };
  const isOutside = (box: Box, other: Box): boolean =>
    box.left < other.left - 1 ||
    box.right > other.right + 1 ||
    box.top < other.top - 1 ||
    box.bottom > other.bottom + 1;
  const isScrolledAway = (one: Element, box: Box): boolean =>
    isOutside(box, { left: 0, top: 0, right: innerWidth, bottom: innerHeight }) ||
    around(one).some((at) => {
      const { overflowX, overflowY } = getComputedStyle(at);
      const isScrolling =
        (/auto|scroll/.test(overflowY) && at.scrollHeight > at.clientHeight) ||
        (/auto|scroll/.test(overflowX) && at.scrollWidth > at.clientWidth);
      return isScrolling && isOutside(box, at.getBoundingClientRect());
    });
  const isShortened = (one: Element): boolean =>
    [one, ...around(one)].some((at) => {
      const { textOverflow, webkitLineClamp } = getComputedStyle(at);
      return textOverflow === "ellipsis" || !["none", ""].includes(webkitLineClamp);
    });
  const isPassing = (front: Element, one: Element): boolean =>
    [front, ...around(front)].some(
      (at) =>
        !at.contains(one) &&
        (at.matches(
          "[role=tooltip], .tooltip, .tip, .group-head, .docking-signs, [role=menu], [popover]",
        ) ||
          getComputedStyle(at).position === "sticky"),
    );
  const frontAt = (one: Element, x: number, y: number): string => {
    const front = root.elementFromPoint(x, y);
    const isOwn = !front || one.contains(front) || front.contains(one);
    return isOwn || isPassing(front, one) ? "" : nameOf(front);
  };
  const isUnderPassing = (one: Element, { left, top, right, bottom }: Box): boolean => {
    const front = root.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return front !== null && !one.contains(front) && isPassing(front, one);
  };
  const signsOf = (node: Text): Sign[] => {
    const range = document.createRange();
    return [...node.data].slice(0, 400).flatMap((sign, at) => {
      if (sign.trim() === "") {
        return [];
      }
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      return [{ sign, ...plain(range.getBoundingClientRect()) }];
    });
  };
  const wordsIn = (one: Element): Words[] =>
    [...one.childNodes].flatMap((node) => {
      if (!(node instanceof Text) || node.data.trim() === "") {
        return [];
      }
      const signs = signsOf(node).filter(
        (sign) => !isScrolledAway(one, sign) && !isUnderPassing(one, sign),
      );
      const { fontSize, fontWeight } = getComputedStyle(one);
      const size = Number.parseFloat(fontSize);
      const places = [signs[0], signs.at(-1)].flatMap((sign) => sign ?? []);
      const fronts = places.map(({ left, top, right, bottom }) =>
        frontAt(one, (left + right) / 2, (top + bottom) / 2),
      );
      return [
        {
          words: node.data.trim().replaceAll(/\s+/g, " ").slice(0, 50),
          size,
          isLarge: size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700),
          isOff: isOff(one),
          front: fronts.find((front) => front !== "") ?? "",
          signs,
        },
      ];
    });
  const thing = (one: Element): Thing => ({
    name: nameOf(one.closest("button, a, summary") ?? one.parentElement),
    isOff: isOff(one),
    ...plain(one.getBoundingClientRect()),
  });
  const shown = [...root.querySelectorAll("*:not(style, script, svg *)")].filter(isShown);
  const wholeScreen = shown.findLast((one) => one.matches("[aria-modal=true], dialog[open]"));
  const seen = shown.filter((one) => !wholeScreen || wholeScreen.contains(one));
  const isWhole = (one: Element): boolean => !isScrolledAway(one, one.getBoundingClientRect());
  const controls = seen.filter(
    (one) =>
      one.ariaLabel !== "More words for this comment" &&
      one.matches("button, a[href], input, textarea, select, summary, [role=slider]"),
  );
  const coveredOf = (one: Element): string[] => {
    const { left, top, width, height } = one.getBoundingClientRect();
    if (Math.min(width, height) < 8) {
      return [];
    }
    const parts = [0.2, 0.5, 0.8];
    const fronts = parts
      .flatMap((across) => parts.map((down) => [across, down] as const))
      .map(([across, down]) => frontAt(one, left + width * across, top + height * down))
      .filter((front) => front !== "");
    return fronts.length > 0
      ? [`COVERED ${nameOf(one)}: ${fronts.length} of 9 places by ${fronts[0]}`]
      : [];
  };
  return {
    width: innerWidth,
    words: seen.filter((one) => !isShortened(one)).flatMap(wordsIn),
    icons: seen
      .filter((one) => one.matches("svg:not(.marks, .marks *, .lines, .lines *)"))
      .filter((one) => one.parentElement !== null && isWhole(one))
      .filter((one) => !isUnderPassing(one, one.getBoundingClientRect()))
      .map(thing),
    pins: seen
      .filter((one) => one.matches(".pin") && isWhole(one))
      .map((one) => ({ ...thing(one), name: nameOf(one) })),
    covered: controls.filter((one) => isWhole(one) && !one.matches(".pin")).flatMap(coveredOf),
  };
}

type Look = (one: Box) => ReturnType<typeof differenceIn>;
function partCut({ signs, size }: Words, ink: Look): string[] {
  const edgeOf = (letters: RegExp, edge: "top" | "bottom"): number | undefined => {
    const found = signs.filter(({ sign }) => letters.test(sign)).slice(0, 12);
    const edges = found.flatMap((one) => ink(one).rows?.[edge] ?? []).sort((a, b) => a - b);
    return edges[Math.floor(edges.length / 2)];
  };
  const isOnOneLine = signs.every(({ top }) => Math.abs(top - (signs[0]?.top ?? 0)) < 2);
  const [line, lowest] = [edgeOf(/[aemnruvwxz]/, "bottom"), edgeOf(/[gpqy]/, "bottom")];
  const [middle, highest] = [edgeOf(/[aemnrsuvwxz]/, "top"), edgeOf(/[bdhkl]/, "top")];
  const isShort = (far: number | undefined, near: number | undefined): boolean =>
    isOnOneLine && far !== undefined && near !== undefined && Math.abs(far - near) < 0.1 * size;
  return [
    ...(isShort(lowest, line) ? ["the lower ends of the letters are cut"] : []),
    ...(isShort(highest, middle) ? ["the upper ends of the letters are cut"] : []),
  ];
}
function faultsOfWords(all: Words, ink: Look): string[] {
  const { words, isLarge, isOff, front, signs } = all;
  const letters = signs.filter(({ sign }) => /[\p{L}\p{N}]/u.test(sign));
  const found = letters.map((sign) => ink(sign));
  const missing = found.filter(({ count }) => count === 0).length;
  const strongest = Math.max(...found.map((one) => one.contrast), 1);
  const under = front ? ` (under ${front})` : "";
  const isWeak = !isOff && letters.length > 2 && missing === 0 && strongest < (isLarge ? 3 : 4.5);
  return [
    ...(missing > 0 ? [`${missing} of ${letters.length} letters are not seen${under}`] : []),
    ...(isWeak ? [`the letters have a contrast of ${strongest.toFixed(1)}`] : []),
    ...(missing === 0 ? partCut(all, ink) : []),
  ].map((fault) => `SEEN WORDS "${words}": ${fault}`);
}
function faultsOfIcon({ name, isOff, ...box }: Thing, ink: Look): string[] {
  const { count, contrast } = ink(box);
  if (count === 0) {
    return [`SEEN ICON of ${name}: nothing of it is seen`];
  }
  return contrast < 3 && !isOff
    ? [`SEEN ICON of ${name}: a contrast of ${contrast.toFixed(1)}`]
    : [];
}
function faultsOfPin(
  { name, left, top, right, bottom }: Thing,
  ink: Look,
  scale: number,
): string[] {
  const corner = Math.min(right - left, bottom - top) * 0.2;
  const inside = {
    left: left + corner,
    top: top + corner,
    right: right - corner,
    bottom: bottom - corner,
  };
  const size = (inside.right - inside.left) * (inside.bottom - inside.top) * scale ** 2;
  const whole = ink(inside).count / Math.max(1, size);
  return whole < 0.9 ? [`SEEN NUMBER ${name}: ${Math.round(whole * 100)} % of it is seen`] : [];
}

const isInAControl = ({ name }: ReturnType<typeof signsIn>[number]): boolean =>
  /,(cap|quiet|button|kbd|badge|number|count-badge|writing-add|pin)\b/.test(name);

interface Centered {
  readonly name: string;
  readonly kind: "letter" | "icon";
  readonly box: Box;
  readonly faces: readonly Box[];
  readonly isAlone: boolean;
}
function centeredIn(
  shot: Buffer,
  scale: number,
  signs: readonly ReturnType<typeof signsIn>[number][],
): Centered[] {
  return signs.flatMap((sign) => {
    const [measured] = measureInk(shot, scale, [sign]);
    const control = {
      left: sign.face.left * scale,
      top: sign.face.top * scale,
      right: sign.face.right * scale,
      bottom: sign.face.bottom * scale,
    };
    const face = measured?.face ?? control;
    const isCovered = face.bottom - face.top < 0.7 * (control.bottom - control.top);
    return isCovered ? [] : [{ ...sign, faces: [face, control] }];
  });
}
const nearest = (offsets: readonly number[]): number =>
  offsets.reduce((best, one) => (Math.abs(one) < Math.abs(best) ? one : best));
const faultsOfInk = (
  signs: readonly Centered[],
  inkOf: Readonly<Record<"letter" | "icon", Look>>,
  scale: number,
): string[] =>
  signs.flatMap(({ name, kind, box, faces, isAlone }) => {
    const [control] = faces.slice(-1);
    const whole = control && {
      left: control.left / scale,
      top: control.top / scale,
      right: control.right / scale,
      bottom: control.bottom / scale,
    };
    const [firstCapital, all] = [inkOf[kind](box).ends, whole && inkOf[kind](whole).ends];
    if (!firstCapital || !all) {
      return [];
    }
    const down = nearest(
      faces.map((face) => (firstCapital.top + firstCapital.bottom - face.top - face.bottom) / 2),
    );
    const across = nearest(
      faces.map((face) => (all.left + all.right - face.left - face.right) / 2),
    );
    return Math.abs(down) > 1 || (isAlone && Math.abs(across) > 1)
      ? [`INK of ${name.slice(0, 40)}: ${down.toFixed(1)} down, ${across.toFixed(1)} across`]
      : [];
  });

async function readWhenStill(page: Page, person: Person): Promise<Places> {
  let before = "";
  for (let tries = 0; tries < 30; tries += 1) {
    const places = await person.look(readPlaces);
    const now = JSON.stringify(places);
    if (now === before) {
      return places;
    }
    before = now;
    await page.waitForTimeout(100);
  }
  throw new Error("Something on the page did not stop moving for 3 seconds");
}

/** What the picture of a page shows of the tool, where its boxes and styles may say something else. */
export async function faultsSeen(page: Page, person: Person): Promise<string[]> {
  const shotWith = async (rules: string): Promise<Buffer> => {
    await person.look(wear, rules);
    return page.screenshot({ animations: "disabled" });
  };
  const pictureWith = async (rules: string): Promise<Picture> => pictureIn(await shotWith(rules));
  const isStill = await page.evaluate(
    () => !document.querySelector("canvas") && (visualViewport?.scale ?? 1) === 1,
  );
  try {
    await person.look(wear, "* { pointer-events: auto !important; }");
    const places = await readWhenStill(page, person);
    const signs = (await person.look(signsIn)).filter(isInAControl);
    const shot = await shotWith(hiding.nothing);
    const now = pictureIn(shot);
    const without = {
      words: await pictureWith(hiding.words),
      icons: await pictureWith(hiding.icons),
      pins: await pictureWith(hiding.pins),
    };
    const scale = now.width / places.width;
    const inkIn =
      (other: Picture): Look =>
      (box) =>
        differenceIn(now, other, box, scale);
    const isForced = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
    const looks = { letter: inkIn(without.words), icon: inkIn(without.icons) };
    const drawn = [
      ...(isForced ? [] : places.words.flatMap((one) => one.signs.slice(0, 1).map(looks.letter))),
      ...places.icons.map(looks.icon),
    ];
    if (drawn.length > 3 && drawn.every(({ count }) => count === 0)) {
      throw new Error("Nothing was hidden for the comparison");
    }
    return [
      ...faultsOfInk(
        centeredIn(
          shot,
          scale,
          signs.filter(({ kind }) => !isForced || kind === "icon"),
        ),
        looks,
        scale,
      ),
      ...places.covered,
      ...(isForced ? [] : places.words.flatMap((one) => faultsOfWords(one, inkIn(without.words)))),
      ...places.icons.flatMap((one) => faultsOfIcon(one, inkIn(without.icons))),
      ...(isStill && !isForced
        ? places.pins.flatMap((one) => faultsOfPin(one, inkIn(without.pins), scale))
        : []),
    ];
  } finally {
    await person.look(wear, hiding.nothing).catch(() => undefined);
  }
}
