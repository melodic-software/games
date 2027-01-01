import { type Box, cornersOf, type Drawing, type Point, type Size } from "./shapes.ts";

export const grips = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;
export type Grip = (typeof grips)[number] | "whole";
export type Stroke = readonly [Point, ...Point[]];

const clickPixels = 4;
export const isClick = ([first, ...others]: Stroke): boolean =>
  others.every(({ x, y }) => Math.hypot(x - first.x, y - first.y) < clickPixels);

export const drawingAcross = (
  kind: "rectangle" | "ellipse",
  [first, ...others]: Stroke,
): Drawing => ({ kind, points: cornersOf(first, others.at(-1) ?? first) });

const between = (least: number, value: number, most: number): number =>
  Math.min(Math.max(value, least), most);

function inProportion(from: Point, to: Point, ratio: number, room: Size): Point {
  const [across, down] = [to.x < from.x ? -1 : 1, to.y < from.y ? -1 : 1];
  const width = Math.min(
    Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y) * ratio),
    across < 0 ? from.x : room.width - from.x,
    (down < 0 ? from.y : room.height - from.y) * ratio,
  );
  return { x: from.x + across * width, y: from.y + (down * width) / ratio };
}

interface Shift {
  readonly isHeld: boolean;
  readonly makesBox: boolean;
  readonly room: Size;
}
export function withShift(
  stroke: Stroke,
  { isHeld, makesBox, room }: Shift,
): { readonly stroke: Stroke; readonly isJoining: boolean } {
  const [first, ...others] = stroke;
  const last = others.at(-1);
  if (!isHeld || !last || !makesBox || isClick(stroke)) {
    return { stroke, isJoining: isHeld };
  }
  return { stroke: [first, inProportion(first, last, 1, room)], isJoining: false };
}

interface Change {
  readonly grip: Grip;
  readonly by: Point;
  readonly isInProportion: boolean;
  readonly room: Size;
}
export function changedBox(
  { x, y, width, height }: Box,
  { grip, by, isInProportion, room }: Change,
): Point[] {
  if (grip === "whole") {
    const start = {
      x: between(Math.min(0, x), x + by.x, Math.max(x, room.width - width)),
      y: between(Math.min(0, y), y + by.y, Math.max(y, room.height - height)),
    };
    return cornersOf(start, { x: start.x + width, y: start.y + height });
  }
  const [isRight, isBottom] = [grip.endsWith("right"), grip.startsWith("bottom")];
  const fixed = { x: isRight ? x : x + width, y: isBottom ? y : y + height };
  const corner = { x: isRight ? x + width : x, y: isBottom ? y + height : y };
  const pulled = {
    x: between(Math.min(0, corner.x), corner.x + by.x, Math.max(corner.x, room.width)),
    y: between(Math.min(0, corner.y), corner.y + by.y, Math.max(corner.y, room.height)),
  };
  return cornersOf(
    fixed,
    isInProportion && width > 0 && height > 0
      ? inProportion(fixed, pulled, width / height, room)
      : pulled,
  );
}
