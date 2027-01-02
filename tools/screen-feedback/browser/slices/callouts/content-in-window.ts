import type { Point } from "#core/shapes.ts";

import { drawn, pressed } from "../../surface/things.ts";
import type { Content } from "./place-callouts.ts";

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
    const box = element.getBoundingClientRect();
    if (box.width * box.height > 0 && !isInWindow(box) && !hangsOut(element)) {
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
      top = isInWindow(at.getBoundingClientRect()) ? at : top;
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
