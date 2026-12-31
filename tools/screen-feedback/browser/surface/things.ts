import type { Point } from "../../core/shapes.ts";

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
const key = "button, summary, [role=button]";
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

const isEmptyLayer = (element: Element): boolean =>
  element.childElementCount === 0 &&
  !element.matches("input, select, textarea") &&
  showsNothing(element);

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
  const seen = all.find((one) => !isEmptyLayer(one));
  const first = seen && all[0] && !seen.contains(all[0]) ? seen : all[0];
  const film = all.find((one) => one instanceof HTMLVideoElement);
  if (!first || (film && all.slice(0, all.indexOf(film)).every(showsNothing))) {
    return film ?? first;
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

interface Sides {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
const areaOf = ({ left, top, right, bottom }: Sides): number =>
  Math.max(0, right - left) * Math.max(0, bottom - top);
const common = (one: Sides, other: Sides): number =>
  areaOf({
    left: Math.max(one.left, other.left),
    top: Math.max(one.top, other.top),
    right: Math.min(one.right, other.right),
    bottom: Math.min(one.bottom, other.bottom),
  });

const boxOf = (element: Element): DOMRect => element.getBoundingClientRect();
function boxesOf(element: Element): DOMRect[] {
  if (!hasOwnText(element)) {
    return [boxOf(element)];
  }
  const words = new Range();
  words.selectNodeContents(element);
  return [boxOf(element), words.getBoundingClientRect()];
}
const mostCovered = 8;
const slack = 2;

const holds = (outer: Sides, inner: Sides): boolean =>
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
  if (element === host || (areaOf(own) > 0 && common(own, box) === 0)) {
    return [];
  }
  const parts = boxesOf(element).map((one) => ({
    own: areaOf(one),
    both: common(one, box),
  }));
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

export function thingsIn(box: DOMRect, host: Element): { thing: Element; covers: Element[] } {
  const holder = holderOf(box, host);
  const touched = touchedIn(holder, box, host);
  const best = touched.toSorted((one, other) => other.share - one.share)[0];
  const thing = best && best.share > 0.5 ? best.element : holder;
  const covered = touched.filter(({ element, inside }) => element !== holder && inside > 0.5);
  return {
    thing,
    covers: covered
      .map(({ element }) => element)
      .filter((one, _index, all) => !all.some((other) => other !== one && other.contains(one)))
      .filter((one) => !one.contains(thing))
      .slice(0, mostCovered),
  };
}
