import type { WindowPlacement } from "./generated/feedback-settings.ts";
import type { Box, Point } from "./shapes.ts";

export type Position = NonNullable<WindowPlacement["position"]>;
type Corner = Extract<Position, `${string}-${string}`>;
type Side = "left" | "right" | "bottom";
export const corners = [
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
] as const satisfies readonly Corner[];
export const sides = ["left", "right", "bottom"] as const satisfies readonly Side[];
export const isSide = (position: Position): position is Side =>
  sides.some((side) => side === position);
export const isCorner = (position: Position): position is Corner =>
  corners.some((corner) => corner === position);

const freeCornerBeside = (others: readonly Position[]): Position =>
  corners.find((corner) => !others.includes(corner)) ?? "floating";
export const freePosition = (wanted: Position, others: readonly Position[]): Position =>
  isCorner(wanted) && others.includes(wanted) ? freeCornerBeside(others) : wanted;
export function placedApart(wanted: readonly Position[]): readonly Position[] {
  const placed: Position[] = [];
  for (const position of wanted) {
    placed.push(freePosition(position, placed));
  }
  return placed;
}

export const gap = 12;
const nearEdge = 28;
const nearEndOfEdge = 130;
const nearPosition = 56;
const beginsAfter = 4;
const leavesSideAfter = 24;
const leavesPanelAfter = 12;
const floatsAwayBy = 48;

const holdsUntil = (from: Position): number => {
  if (from === "panel") {
    return leavesPanelAfter;
  }
  return isSide(from) ? leavesSideAfter : beginsAfter;
};
export const beginsDrag = (from: Position, by: Point): boolean =>
  Math.hypot(by.x, by.y) > holdsUntil(from);

function distancesFromEdges({ x, y }: Point, room: Box) {
  return {
    left: x - room.x,
    right: room.x + room.width - x,
    top: y - room.y,
    bottom: room.y + room.height - y,
  };
}
type EdgeAcross = "left" | "right";
type EdgeDown = "top" | "bottom";
const edgesOf = (corner: Corner) => corner.split("-") as [EdgeDown, EdgeAcross];

/** How much of the room another window takes at an edge, in pixels. */
export type Taken = Readonly<Partial<Record<Side, number>>>;
export interface Drag {
  readonly hand: Point;
  readonly box: Box;
  readonly room: Box;
  readonly positions: readonly Position[];
  readonly panel?: Box | undefined;
  readonly taken?: (corner: Corner) => Taken;
}
const holds = ({ x, y, width, height }: Box, hand: Point): boolean =>
  hand.x >= x && hand.x <= x + width && hand.y >= y && hand.y <= y + height;
export function landing({ hand, box, room, positions, panel, taken }: Drag): Position {
  if (panel && holds(panel, hand)) {
    return "panel";
  }
  const away = distancesFromEdges(hand, room);
  const endAcross = Math.min(nearEndOfEdge, room.width / 4);
  const endDown = Math.min(nearEndOfEdge, room.height / 4);
  const start = distancesFromEdges(box, room);
  const end = distancesFromEdges({ x: box.x + box.width, y: box.y + box.height }, room);
  const ofBox = { left: start.left, top: start.top, right: end.right, bottom: end.bottom };

  const meansCorner = (corner: Corner): boolean => {
    const [down, across] = edgesOf(corner);
    const isAtSide = away[across] < nearEdge && away[down] < endDown;
    const isAtFoot = down === "bottom" && away.bottom < nearEdge && away[across] < endAcross;
    return isAtSide || isAtFoot;
  };
  const isBesideCorner = (corner: Corner): boolean => {
    const [down, across] = edgesOf(corner);
    const beside = { top: 0, left: 0, right: 0, bottom: 0, ...taken?.(corner) };
    const [fromSide, fromEnd] = [ofBox[across] - beside[across], ofBox[down] - beside[down]];
    return Math.hypot(fromSide - gap, fromEnd - gap) < nearPosition;
  };
  const meant: readonly Position[] = [
    ...corners.filter(meansCorner),
    ...sides.filter((side) => away[side] < nearEdge),
    ...corners.filter(isBesideCorner),
  ];
  return meant.find((position) => positions.includes(position)) ?? "floating";
}

export function floatFrom(from: Position, { x, y }: Point): WindowPlacement {
  const at = { x: Math.round(x), y: Math.round(y) };
  return { position: "floating", ...at, ...(from !== "floating" && { lastDockPosition: from }) };
}
export const dockAt = (position: Exclude<Position, "floating">): WindowPlacement => ({
  position,
  ...(isSide(position) && { isCollapsed: false }),
});
export function towardsMiddle(box: Box, room: Box): Point {
  const isAtRight = box.x + box.width / 2 > room.x + room.width / 2;
  const isAtBottom = box.y + box.height / 2 > room.y + room.height / 2;
  return {
    x: box.x + (isAtRight ? -floatsAwayBy : floatsAwayBy),
    y: box.y + (isAtBottom ? -floatsAwayBy : floatsAwayBy),
  };
}
export const keptInside = (at: Point, { width, height }: Box, room: Box, fromEdge = 0): Point => ({
  x: Math.max(room.x + fromEdge, Math.min(at.x, room.x + room.width - width - fromEdge)),
  y: Math.max(room.y + fromEdge, Math.min(at.y, room.y + room.height - height - fromEdge)),
});

export const isBound = (position: Position): boolean => isSide(position) || position === "panel";

export interface Edge {
  readonly across: -1 | 0 | 1;
  readonly down: -1 | 0 | 1;
}
export const pulled = (box: Box, { across, down }: Edge, by: Point): Box => ({
  x: across < 0 ? box.x + by.x : box.x,
  y: down < 0 ? box.y + by.y : box.y,
  width: box.width + across * by.x,
  height: box.height + down * by.y,
});
export type Form = Position | "sheet";
const heightNames: Partial<Record<Form, "bottomHeight" | "sheetHeight">> = {
  bottom: "bottomHeight",
  sheet: "sheetHeight",
};
export function sizeToKeep(
  form: Form,
  { x, y, width, height }: Box,
  { across, down }: Edge,
  unit: number,
): WindowPlacement {
  const inUnits = (pixels: number): number => Math.round((10 * pixels) / unit) / 10;
  const isAtSide = form === "left" || form === "right";
  return {
    ...(across !== 0 && { [isAtSide ? "sideWidth" : "width"]: inUnits(width) }),
    ...(down !== 0 && { [heightNames[form] ?? "height"]: inUnits(height) }),
    ...(form === "floating" && { x: Math.round(x), y: Math.round(y) }),
  };
}
