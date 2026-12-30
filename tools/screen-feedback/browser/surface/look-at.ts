import type { Box, PlaceState, Where } from "../../core/contracts.ts";
import type { Origin, Spot } from "../../core/generated/feedback-log.ts";
import { cornersOf, type Point, pathOf } from "../../core/shapes.ts";
import { isSeen } from "./is-seen.ts";
import type { Finder, Place } from "./resolve.ts";

export interface Marked {
  readonly spot: Omit<Spot, "state">;
  /** Where the arrow begins that points at the spot. */
  readonly from?: Origin | undefined;
}
/** A mark as it is on the page now. */
export interface Look {
  readonly state: PlaceState;
  /** What to draw, in pixels of the window. */
  readonly path: string;
  readonly isWords: boolean;
  readonly box: DOMRect;
  /** All that an arrow takes, from its beginning to its head. */
  readonly arrow?: DOMRect;
  /** Where the number stands. It covers neither a spot nor the head of an arrow. */
  readonly pin: Point;
  readonly elements: readonly Element[];
}

const sizeOf = ({ x, y, width, height }: DOMRect): Box => ({ x, y, width, height });
/** In plain numbers, for another document. */
export const whereIs = ({ box, arrow }: Pick<Look, "box" | "arrow">): Where => ({
  box: sizeOf(box),
  ...(arrow && { arrow: sizeOf(arrow) }),
});

const apart = 4;
const round = 4;
const spotSize = 7;
const headSize = 14;
const headAngle = 0.5;
const secondsOfMark = 0.5;

const around = ({ x, y, width, height }: DOMRect): string => {
  const corner = (across: number, down: number): string =>
    `a${round} ${round} 0 0 1 ${across * round} ${down * round}`;
  const [right, down] = [width + 2 * (apart - round), height + 2 * (apart - round)];
  return `M${x - apart + round} ${y - apart}h${right}${corner(1, 1)}v${down}${corner(-1, 1)}h${-right}${corner(-1, -1)}v${-down}${corner(1, -1)}z`;
};
const ring = ({ x, y }: Point): string =>
  `M${x - spotSize} ${y}a${spotSize} ${spotSize} 0 1 0 ${2 * spotSize} 0a${spotSize} ${spotSize} 0 1 0 ${-2 * spotSize} 0z`;

/** A line with a head at its end. */
export function arrowPath(from: Point, to: Point): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const barb = (turn: number): Point => ({
    x: to.x - headSize * Math.cos(angle + turn),
    y: to.y - headSize * Math.sin(angle + turn),
  });
  return pathOf([from, to]) + pathOf([barb(headAngle), to, barb(-headAngle)]);
}

export function boxAround(points: readonly Point[]): DOMRect {
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return new DOMRect(x, y, Math.max(...xs) - x, Math.max(...ys) - y);
}
const cornersOfBox = ({ left, top, right, bottom }: DOMRect): Point[] => [
  { x: left, y: top },
  { x: right, y: bottom },
];
const wholeOf = (boxes: readonly DOMRect[]): DOMRect =>
  boxes.length === 0 ? new DOMRect() : boxAround(boxes.flatMap(cornersOfBox));

function within(inner: DOMRect, outer: DOMRect): DOMRect {
  const [left, top] = [Math.max(inner.left, outer.left), Math.max(inner.top, outer.top)];
  const [right, bottom] = [
    Math.min(inner.right, outer.right),
    Math.min(inner.bottom, outer.bottom),
  ];
  return right < left || bottom < top ? inner : new DOMRect(left, top, right - left, bottom - top);
}

const isAtItsTime = ({ element, seconds }: Place): boolean =>
  seconds === undefined ||
  !(element instanceof HTMLVideoElement) ||
  Math.abs(element.currentTime - seconds) <= secondsOfMark;

function drawingOf({ range, boxes, drawing }: Place): string {
  if (range) {
    return boxes
      .map(({ x, y, right, bottom }) => pathOf(cornersOf({ x, y }, { x: right, y: bottom }), true))
      .join("");
  }
  const [point, ...others] = drawing?.points ?? [];
  if (!drawing || !point) {
    return around(wholeOf(boxes));
  }
  return others.length === 0 ? ring(point) : pathOf(drawing.points, drawing.isClosed);
}

function pinOf({ x, y, width, height }: DOMRect): Point {
  const aside = width === 0 && height === 0 ? spotSize + apart : 0;
  return { x: x - aside, y: y - aside };
}

function lookAtPlace(place: Place, host: Element): Look {
  const { element, range, boxes, drawing } = place;
  const box = drawing ? boxAround(drawing.points) : wholeOf(boxes);
  const parts = drawing && boxes[0] ? [within(box, boxes[0])] : boxes;
  const isShown = isAtItsTime(place) && isSeen(element, parts, host);
  return {
    state: place.isSure ? (isShown ? "shown" : "hidden") : "unsure",
    path: boxes.length === 0 ? "" : drawingOf(place),
    isWords: range !== undefined,
    box,
    pin: pinOf(box),
    elements: [element],
  };
}

const worstOf = (...states: readonly PlaceState[]): PlaceState =>
  (["unsure", "hidden"] as const).find((one) => states.includes(one)) ?? "shown";

/** Undefined: it is gone, or was never in this document. */
export function lookAt({ spot, from }: Marked, finder: Finder, host: Element): Look | undefined {
  const to = finder.place(spot.source, spot.selector);
  const target = to && lookAtPlace(to, host);
  if (!from || !target) {
    return target;
  }
  const start = finder.place(from.source, from.selector);
  const origin = start && lookAtPlace(start, host);
  return (
    origin && {
      ...target,
      pin: origin.box,
      arrow: wholeOf([origin.box, target.box]),
      state: worstOf(origin.state, target.state),
      path: origin.path && target.path && arrowPath(origin.box, target.box),
      elements: [...origin.elements, ...target.elements],
    }
  );
}
