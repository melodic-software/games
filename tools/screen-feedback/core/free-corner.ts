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
