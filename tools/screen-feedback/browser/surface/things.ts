import type { Content } from "../../core/place-callouts.ts";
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
const isInWindow = ({ left, top, right, bottom }: DOMRect): boolean =>
  right > 0 && bottom > 0 && left < innerWidth && top < innerHeight;
const isClosed = (element: Element): boolean =>
  element.localName.includes("-") && !element.shadowRoot && !element.hasChildNodes();
const fields = ["input", "select", "textarea"].join();
const controls = [
  pressed,
  fields,
  drawn,
  ...["link", "tab", "menuitem", "slider"].map((role) => `[role=${role}]`),
  "[onclick]",
  // Why: a script alone puts the focus on a thing with a negative number, often on a whole page.
  "[tabindex]:not([tabindex^='-'])",
  "[contenteditable]:not([contenteditable=false])",
].join();

// Why: nobody can point more exactly than this, so no key is smaller (WCAG 2.2, 2.5.8).
const smallestKey = 24;
const partsToTry = [
  [0.5, 0.5],
  [0.25, 0.25],
  [0.75, 0.75],
  [0.25, 0.75],
  [0.75, 0.25],
] as const;

function thingSeenAt({ x, y }: Point, host: Element): Element | undefined {
  const first = document.elementFromPoint(x, y);
  return first === host
    ? document.elementsFromPoint(x, y).find((one) => one !== host)
    : (first ?? undefined);
}
// Why: the page names what is in a web component by the element that holds it.
function onPage(element: Element): Element {
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? onPage(root.host) : element;
}
const hangsOut = ({ scrollWidth, clientWidth, scrollHeight, clientHeight }: Element): boolean =>
  scrollWidth > clientWidth || scrollHeight > clientHeight;

interface ContentBox extends DOMRect {
  isFrame?: boolean;
}
/**
 * The boxes of what a person can read or press in the window now, also where the tool covers it. This
 * reads the page, so it is for when the page stands still. It does not know a thing without words,
 * picture or role that only a script makes a key.
 */
export function contentInWindow(host: Element): Content[] {
  const boxes: ContentBox[] = [];
  const looked = new Set<Element>([host]);
  const passedOver = new Set<Element>();
  const others = new Set<Element>();
  const words = new Range();
  function add(box: DOMRect, around: Element): ContentBox | undefined {
    if (box.width === 0 || !isInWindow(box)) {
      return undefined;
    }
    const [left, top] = [Math.max(box.left, 0), Math.max(box.top, 0)];
    const [width, height] = [
      Math.min(box.right, innerWidth) - left,
      Math.min(box.bottom, innerHeight) - top,
    ];
    const holder = onPage(around);
    // Why: a row that is scrolled out of its list still has a box, and of a long text only a part may be seen.
    const isSeen = partsToTry.some(([across, down]) => {
      const seen = thingSeenAt({ x: left + across * width, y: top + down * height }, host);
      if (!seen || holder.contains(seen) || seen.contains(holder)) {
        return seen !== undefined;
      }
      others.add(seen);
      return false;
    });
    return isSeen ? boxes[boxes.push(box) - 1] : undefined;
  }
  function look(element: Element): void {
    if (looked.has(element)) {
      return;
    }
    looked.add(element);
    const box = boxOf(element);
    // Why: most of a long page is not in the window.
    if (areaOf(box) > 0 && !isInWindow(box) && !hangsOut(element)) {
      passedOver.add(element);
      return;
    }
    const own = element.matches(controls) || isClosed(element) ? add(box, element) : undefined;
    const countBefore = boxes.length;
    if (!element.matches(`${fields}, ${drawn}`)) {
      lookInto(element);
    }
    if (own && boxes.length > countBefore) {
      own.isFrame = true;
    }
  }
  function lookInto(around: Element): void {
    for (const node of [...(around.shadowRoot?.childNodes ?? []), ...around.childNodes]) {
      if (node instanceof Text && node.data.trim() !== "") {
        words.selectNodeContents(node);
        add(words.getBoundingClientRect(), around);
      } else if (node instanceof Element) {
        look(node);
      }
    }
  }
  // Why: a fixed bar stays in the window when the part of the page that holds it is scrolled away.
  function lookIfLeftBehind(element: Element): void {
    let top: Element | undefined;
    let at: Element | null = element;
    while (at && !looked.has(at)) {
      top = isInWindow(boxOf(at)) ? at : top;
      at = at.parentElement;
    }
    if (top && at && passedOver.has(at)) {
      look(top);
    }
  }
  function* emptyPlaces(): Generator<Point> {
    for (let y = smallestKey / 2; y < innerHeight; y += smallestKey) {
      for (let x = smallestKey / 2; x < innerWidth; x += smallestKey) {
        if (
          !boxes.some((one) => x >= one.left && x < one.right && y >= one.top && y < one.bottom)
        ) {
          yield { x, y };
        }
      }
    }
  }

  lookInto(document.documentElement);
  if (passedOver.size > 0) {
    for (const point of emptyPlaces()) {
      const seen = thingSeenAt(point, host);
      if (seen) {
        others.add(seen);
      }
    }
    others.forEach(lookIfLeftBehind);
  }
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
