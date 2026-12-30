import type { Point } from "../../core/shapes.ts";

/** What a browser draws as one picture, so a place in it is only a point. */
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
const pressed = "button, a[href], summary, [role=button]";
const clear = /^transparent$|[,/] 0\)$/;

const hasOwnText = ({ childNodes }: Element): boolean =>
  [...childNodes].some((node) => node instanceof Text && node.data.trim() !== "");

/** Something can lie over a thing and hide nothing of it. */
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

/** What a person means who points there. */
export function thingAt({ x, y }: Point, host: Element): Element | undefined {
  const all = document.elementsFromPoint(x, y).filter((one) => one !== host);
  const [first] = all;
  // Why: a film often lies beneath a layer that only takes the clicks.
  const film = all.find((one) => one instanceof HTMLVideoElement);
  if (!first || (film && all.slice(0, all.indexOf(film)).every(showsNothing))) {
    return film ?? first;
  }
  const picture = first.closest("svg");
  return picture ? (picture.closest(pressed) ?? picture) : first;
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
  const both = common(own, box);
  if (element === host || (areaOf(own) > 0 && both === 0)) {
    return [];
  }
  const children = element.matches(drawn) ? [] : [...element.children];
  return [
    {
      element,
      share: both / (areaOf(own) + areaOf(box) - both),
      inside: both / (areaOf(own) || 1),
    },
    ...children.flatMap((child) => touchedIn(child, box, host)),
  ];
}

/**
 * What a person means who draws around or across something: the thing that has more than half in
 * common with the drawing, else the smallest one that holds it. The others are what lies in it.
 */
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
