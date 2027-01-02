import type { corners } from "./docking.ts";
import { type Box, commonArea, type Size } from "./shapes.ts";

export type Corner = (typeof corners)[number];

const across = {
  "bottom-right": "bottom-left",
  "bottom-left": "bottom-right",
  "top-right": "top-left",
  "top-left": "top-right",
} as const;
const upright = {
  "bottom-right": "top-right",
  "bottom-left": "top-left",
  "top-right": "bottom-right",
  "top-left": "bottom-left",
} as const;

const boxIn = (corner: Corner, size: Size, room: Size): Box => ({
  ...size,
  x: corner.endsWith("left") ? 0 : room.width - size.width,
  y: corner.startsWith("top") ? 0 : room.height - size.height,
});

/** How far a thing that lies along the foot has to rise, so that it leaves "clear" free. */
export function riseAbove(clear: Box | undefined, height: number, room: Box): number {
  const foot = { ...room, y: room.y + room.height - height, height };
  if (clear === undefined || commonArea(foot, clear) === 0) {
    return 0;
  }
  const rise = room.y + room.height - clear.y;
  return rise + height > room.height ? 0 : rise;
}

export function freeCorner(
  start: Corner,
  clear: Box | undefined,
  { size, room }: { readonly size: Size; readonly room: Size },
): Corner {
  const inOrder = [start, across[start], upright[start], upright[across[start]]];
  const isFree = (corner: Corner): boolean =>
    clear === undefined || commonArea(boxIn(corner, size, room), clear) === 0;
  return inOrder.find(isFree) ?? start;
}
