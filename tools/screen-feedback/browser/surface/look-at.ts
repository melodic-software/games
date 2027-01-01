import type { PlaceState, Where } from "../../core/contracts.ts";
import type { Origin, Target } from "../../core/generated/feedback-log.ts";
import {
  type Box,
  cornersOf,
  type Drawing,
  type Point,
  pathOf,
  pathOfDrawing,
} from "../../core/shapes.ts";
import { isSeen } from "./is-seen.ts";
import type { Finder, Place } from "./resolve.ts";
import { rectAround } from "./things.ts";

export interface Marked {
  readonly target: Omit<Target, "state">;
  readonly from?: Origin | undefined;
}
export interface Look {
  readonly state: PlaceState;
  readonly path: string;
  readonly isWords: boolean;
  readonly drawing?: Drawing;
  readonly box: DOMRect;
  readonly arrow?: DOMRect;
  readonly pin: Point;
  readonly things: readonly (readonly Element[])[];
}

const sizeOf = ({ x, y, width, height }: DOMRect): Box => ({ x, y, width, height });
export const whereIs = ({ box, arrow }: Pick<Look, "box" | "arrow">): Where => ({
  box: sizeOf(box),
  ...(arrow && { arrow: sizeOf(arrow) }),
});

const apart = 4;
const round = 4;
const pointSize = 7;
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
  `M${x - pointSize} ${y}a${pointSize} ${pointSize} 0 1 0 ${2 * pointSize} 0a${pointSize} ${pointSize} 0 1 0 ${-2 * pointSize} 0z`;

export function arrowPath(from: Point, to: Point): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const barb = (turn: number): Point => ({
    x: to.x - headSize * Math.cos(angle + turn),
    y: to.y - headSize * Math.sin(angle + turn),
  });
  return pathOf([from, to]) + pathOf([barb(headAngle), to, barb(-headAngle)]);
}

const cornersOfBox = ({ left, top, right, bottom }: DOMRect): Point[] => [
  { x: left, y: top },
  { x: right, y: bottom },
];
const wholeOf = (boxes: readonly DOMRect[]): DOMRect =>
  boxes.length === 0 ? new DOMRect() : rectAround(boxes.flatMap(cornersOfBox));

const fromEdge = 1;
const inside = (at: number, from: number, to: number): number =>
  to - from < 2 * fromEdge
    ? (from + to) / 2
    : Math.min(Math.max(at, from + fromEdge), to - fromEdge);
function within(inner: DOMRect, outer: DOMRect): DOMRect {
  const isApart =
    inner.left > outer.right + fromEdge ||
    inner.right < outer.left - fromEdge ||
    inner.top > outer.bottom + fromEdge ||
    inner.bottom < outer.top - fromEdge;
  if (isApart) {
    return inner;
  }
  const [left, right] = [inner.left, inner.right].map((x) => inside(x, outer.left, outer.right));
  const [top, bottom] = [inner.top, inner.bottom].map((y) => inside(y, outer.top, outer.bottom));
  return rectAround([
    { x: left ?? 0, y: top ?? 0 },
    { x: right ?? 0, y: bottom ?? 0 },
  ]);
}

const isAtItsTime = ({ parts: [{ element, seconds }] }: Place): boolean =>
  seconds === undefined ||
  !(element instanceof HTMLVideoElement) ||
  Math.abs(element.currentTime - seconds) <= secondsOfMark;

function drawingOf({ parts, drawing }: Place): string {
  const boxes = parts.flatMap((part) => part.boxes);
  if (parts[0].range) {
    return boxes
      .map(({ x, y, right, bottom }) => pathOf(cornersOf({ x, y }, { x: right, y: bottom }), true))
      .join("");
  }
  const [point] = drawing?.points ?? [];
  if (!drawing || !point) {
    return around(wholeOf(boxes));
  }
  return drawing.kind === "point" ? ring(point) : pathOfDrawing(drawing);
}

export function pinOf({ x, y, width, height }: DOMRect): Point {
  const aside = width === 0 && height === 0 ? pointSize + apart : 0;
  return { x: x - aside, y: y - aside };
}

function lookAtPlace(place: Place, host: Element): Look {
  const { parts, drawing } = place;
  const boxes = parts.flatMap((part) => part.boxes);
  const box = drawing ? rectAround(drawing.points) : wholeOf(boxes);
  const isOnPageSeen = (): boolean =>
    isAtItsTime(place) &&
    parts.some((part) => {
      const [first] = part.boxes;
      const whole = first && wholeOf([first, part.element.getBoundingClientRect()]);
      return isSeen(part.element, drawing && whole ? [within(box, whole)] : part.boxes, host);
    });
  const isShown = place.bringIntoView ? boxes.length > 0 : isOnPageSeen();
  return {
    state: place.isSure ? (isShown ? "shown" : "hidden") : "unsure",
    path: boxes.length === 0 ? "" : drawingOf(place),
    isWords: parts[0].range !== undefined,
    ...(drawing && { drawing }),
    box,
    pin: pinOf(box),
    things: [parts.map(({ element }) => element)],
  };
}

const worstOf = (...states: readonly PlaceState[]): PlaceState =>
  (["unsure", "hidden"] as const).find((one) => states.includes(one)) ?? "shown";

export function lookAt({ target, from }: Marked, finder: Finder, host: Element): Look | undefined {
  const to = finder.place(target);
  const end = to && lookAtPlace(to, host);
  if (!from || !end) {
    return end;
  }
  const start = finder.place(from);
  const origin = start && lookAtPlace(start, host);
  return (
    origin && {
      ...end,
      pin: origin.box,
      arrow: wholeOf([origin.box, end.box]),
      state: worstOf(origin.state, end.state),
      path: origin.path && end.path && arrowPath(origin.box, end.box),
      things: [...origin.things, ...end.things],
    }
  );
}
