import type { Content } from "../../core/place-callouts.ts";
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

export const rectAround = (points: readonly Point[]): DOMRect =>
  DOMRect.fromRect(boxAround(points));
const boxOf = (element: Element): DOMRect => element.getBoundingClientRect();
const areaOf = ({ width, height }: DOMRect): number => width * height;
function wordsBoxOf(element: Element): DOMRect {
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
  "[tabindex]:not([tabindex^='-'])",
  "[contenteditable]:not([contenteditable=false])",
].join();

const smallestTargetOfWcag = 24;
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
function onPage(element: Element): Element {
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? onPage(root.host) : element;
}
const hangsOut = ({ scrollWidth, clientWidth, scrollHeight, clientHeight }: Element): boolean =>
  scrollWidth > clientWidth || scrollHeight > clientHeight;

interface ContentBox extends DOMRect {
  isFrame?: boolean;
}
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
    for (let y = smallestTargetOfWcag / 2; y < innerHeight; y += smallestTargetOfWcag) {
      for (let x = smallestTargetOfWcag / 2; x < innerWidth; x += smallestTargetOfWcag) {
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
  const parts = boxesOf(element).map((one) => ({
    own: areaOf(one),
    both: commonArea(one, box),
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
