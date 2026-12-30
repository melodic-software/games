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
const key = "button, summary, [role=button]";
/** What a person presses. A picture in it is only its sign. */
export const pressed = `${key}, a[href]`;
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

// Why: such a layer only takes the clicks, and the person does not see it.
const isEmptyLayer = (element: Element): boolean =>
  element.childElementCount === 0 &&
  !element.matches("input, select, textarea") &&
  showsNothing(element);

/** What a person means who points there. */
export function thingAt({ x, y }: Point, host: Element): Element | undefined {
  const all = document.elementsFromPoint(x, y).filter((one) => one !== host);
  const seen = all.find((one) => !isEmptyLayer(one));
  const first = seen && all[0] && !seen.contains(all[0]) ? seen : all[0];
  // Why: a film often lies beneath a layer that only takes the clicks.
  const film = all.find((one) => one instanceof HTMLVideoElement);
  if (!first || (film && all.slice(0, all.indexOf(film)).every(showsNothing))) {
    return film ?? first;
  }
  // Why: a photo in a link is often what is meant itself, and then the place in it counts.
  const picture = first.closest("svg, img");
  const isPhoto = picture instanceof HTMLImageElement;
  return picture ? (picture.closest(isPhoto ? key : pressed) ?? picture) : first;
}

/** The part of a picture or of a web component that lies under a point. */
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
/** What a thing takes that a person sees. A line of text can end long before its element does. */
export function boxOfWords(element: Element): DOMRect {
  if (!hasOwnText(element) || element.matches(pressed)) {
    return boxOf(element);
  }
  const words = new Range();
  words.selectNodeContents(element);
  return words.getBoundingClientRect();
}
const controls = `${pressed}, input, select, textarea, [role=link], [role=tab], [role=menuitem]`;
const isInWindow = ({ left, top, right, bottom }: DOMRect): boolean =>
  right > 0 && bottom > 0 && left < innerWidth && top < innerHeight;

/** The boxes of what a person can read or press in the window now, also where the tool covers it. */
export function contentInWindow(host: Element): DOMRect[] {
  const boxes: DOMRect[] = [];
  const words = new Range();
  function add(box: DOMRect, around: Element): void {
    // Why: a row that is scrolled out of its list still has a box.
    const [seen] =
      box.width > 0 && isInWindow(box)
        ? document
            .elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)
            .filter((one) => one !== host)
        : [];
    if (seen && (around.contains(seen) || seen.contains(around))) {
      boxes.push(box);
    }
  }
  function look(element: Element): void {
    const box = boxOf(element);
    // Why: this runs while the page scrolls, and most of a long page is not in the window.
    if (areaOf(box) > 0 && !isInWindow(box)) {
      return;
    }
    if (element.matches(controls)) {
      add(box, element);
    } else {
      lookInto(element);
    }
  }
  function lookInto(around: Element): void {
    for (const node of around.childNodes) {
      if (node instanceof Text && node.data.trim() !== "") {
        words.selectNodeContents(node);
        add(words.getBoundingClientRect(), around);
      } else if (node instanceof Element) {
        look(node);
      }
    }
  }
  lookInto(document.documentElement);
  return boxes;
}
// Why: a paragraph is as wide as the page, and who draws around its words does not draw around all of it.
const boxesOf = (element: Element): DOMRect[] => [boxOf(element), boxOfWords(element)];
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
