import { boxAround, commonArea, type Point } from "../../core/shapes.ts";
import { pictureBox } from "./picture-box.ts";

export const drawn = [
  "canvas",
  "img",
  "svg",
  "video",
  "picture",
  "object",
  "embed",
  "iframe",
].join();
export const key = "button, summary, [role=button]";
export const pressed = `${key}, a[href]`;
const clear = /^transparent$|[,/] 0\)$/;

const hasOwnText = ({ childNodes }: Element): boolean =>
  [...childNodes].some((node) => node instanceof Text && node.data.trim() !== "");

export function showsNothing(element: Element): boolean {
  if (element.matches(drawn) || hasOwnText(element)) {
    return false;
  }
  const { opacity, backgroundColor, backgroundImage, backdropFilter } = getComputedStyle(element);
  return (
    opacity === "0" ||
    (clear.test(backgroundColor) && backgroundImage === "none" && backdropFilter === "none")
  );
}

function isEmptyLayer(element: Element, point: Point): boolean {
  const inner = element.shadowRoot && partAt(element, point);
  return (
    element.childElementCount === 0 &&
    !element.matches("input, select, textarea") &&
    showsNothing(element) &&
    (!inner || isEmptyLayer(inner, point))
  );
}

const frameIn = (around: Element, { x, y }: Point): Element | undefined =>
  [...around.querySelectorAll("iframe")].find((frame) => {
    const { left, right, top, bottom } = frame.getBoundingClientRect();
    const isThere = left <= x && x < right && top <= y && y < bottom;
    return isThere && getComputedStyle(frame).pointerEvents === "none";
  });

export function thingAt({ x, y }: Point, host: Element): Element | undefined {
  const hit = document.elementsFromPoint(x, y).filter((one) => one !== host);
  const frame = hit[0] && frameIn(hit[0], { x, y });
  const all = frame ? [frame, ...hit] : hit;
  const seen = all.find((one) => !isEmptyLayer(one, { x, y }));
  const first = seen && all[0] && !seen.contains(all[0]) ? seen : all[0];
  const video = all.find((one) => one instanceof HTMLVideoElement);
  if (!first || (video && all.slice(0, all.indexOf(video)).every(showsNothing))) {
    return video ?? first;
  }
  const picture = first.closest("svg, img");
  const isPhoto = picture instanceof HTMLImageElement;
  return picture ? (picture.closest(isPhoto ? key : pressed) ?? picture) : first;
}

export function partAt(thing: Element, { x, y }: Point): Element | undefined {
  if (thing.shadowRoot) {
    const inner = thing.shadowRoot.elementFromPoint(x, y);
    return inner && thing.shadowRoot.contains(inner) ? inner : undefined;
  }
  return thing instanceof SVGElement
    ? document.elementsFromPoint(x, y).find((one) => one !== thing && thing.contains(one))
    : undefined;
}

export const rectAround = (points: readonly Point[]): DOMRect =>
  DOMRect.fromRect(boxAround(points));
const boxOf = (element: Element): DOMRect => element.getBoundingClientRect();
const areaOf = ({ width, height }: DOMRect): number => width * height;
function wordsBoxOf(element: Element): DOMRect {
  const words = new Range();
  words.selectNodeContents(element);
  return words.getBoundingClientRect();
}
const boxesOf = (element: Element): DOMRect[] =>
  hasOwnText(element) ? [boxOf(element), wordsBoxOf(element)] : [boxOf(element)];

function hasOwnLook(element: Element): boolean {
  const { backgroundColor, backgroundImage, boxShadow, borderWidth, borderColor } =
    getComputedStyle(element);
  const hasBorder = !(/^0px( 0px)*$/.test(borderWidth) || clear.test(borderColor));
  return (
    hasBorder || !clear.test(backgroundColor) || backgroundImage !== "none" || boxShadow !== "none"
  );
}
export const seenBoxOf = (element: Element): DOMRect =>
  hasOwnText(element) && !hasOwnLook(element) ? wordsBoxOf(element) : pictureBox(element);

const mostCovered = 8;
const slack = 2;

const holds = (outer: DOMRect, inner: DOMRect): boolean =>
  outer.left <= inner.left + slack &&
  outer.top <= inner.top + slack &&
  outer.right >= inner.right - slack &&
  outer.bottom >= inner.bottom - slack;

function holderOf(box: DOMRect, host: Element): Element {
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  let holder = thingAt(middle, host) ?? document.documentElement;
  while (holder.parentElement && !holds(boxOf(holder), box)) {
    holder = holder.parentElement;
  }
  return holder;
}

interface Touched {
  readonly element: Element;
  readonly share: number;
  readonly inside: number;
}
function touchedIn(element: Element, box: DOMRect, host: Element): Touched[] {
  const own = boxOf(element);
  if (element === host || (areaOf(own) > 0 && commonArea(own, box) === 0)) {
    return [];
  }
  const parts = boxesOf(element).map((one) => ({ own: areaOf(one), both: commonArea(one, box) }));
  const children = element.matches(drawn) ? [] : [...element.children];
  return [
    {
      element,
      share: Math.max(...parts.map((part) => part.both / (part.own + areaOf(box) - part.both))),
      inside: Math.max(...parts.map((part) => part.both / (part.own || 1))),
    },
    ...children.flatMap((child) => touchedIn(child, box, host)),
  ];
}

const isEmpty = (element: Element): boolean =>
  element.childElementCount === 0 &&
  element.shadowRoot === null &&
  !element.matches("input, select, textarea") &&
  showsNothing(element);

function withoutWrappers(element: Element): Element {
  const [only, ...others] = element.children;
  return only && others.length === 0 && !element.matches(drawn) && showsNothing(element)
    ? withoutWrappers(only)
    : element;
}

function mostTelling(all: readonly Element[]): readonly Element[] {
  if (all.length <= mostCovered) {
    return all;
  }
  const farthest = (far: (box: DOMRect) => number): Element | undefined =>
    all.toSorted((one, other) => far(boxOf(other)) - far(boxOf(one)))[0];
  const kept = new Set([
    farthest(({ left }) => -left),
    farthest(({ top }) => -top),
    farthest(({ right }) => right),
    farthest(({ bottom }) => bottom),
    ...all,
  ]);
  const few = [...kept].slice(0, mostCovered);
  return all.filter((one) => few.includes(one));
}

export function thingsIn(
  box: DOMRect,
  host: Element,
): { readonly thing: Element; readonly covers: readonly Element[] } {
  const holder = holderOf(box, host);
  const touched = touchedIn(holder, box, host);
  const best = touched.toSorted((one, other) => other.share - one.share)[0];
  const covered = touched
    .filter(({ element, inside }) => element !== holder && inside > 0.5 && !isEmpty(element))
    .map(({ element }) => element)
    .filter((one, _place, all) => !all.some((other) => other !== one && other.contains(one)))
    .map(withoutWrappers);
  if (best && best.share > 0.5 && (best.element === holder || covered.length < 2)) {
    return { thing: best.element, covers: [] };
  }
  const [only = holder, ...others] = covered;
  return others.length > 0
    ? { thing: holder, covers: mostTelling(covered) }
    : { thing: only, covers: [] };
}
