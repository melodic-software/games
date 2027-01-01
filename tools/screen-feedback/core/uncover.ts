import type { Box } from "./shapes.ts";

const leastFree = 24;

export function scrollThatUncovers(
  mark: Box,
  windows: readonly Box[],
  heightOfPage: number,
): number {
  const [top, bottom] = [mark.y, mark.y + mark.height];
  const over = windows.filter(({ x, width }) => x < mark.x + mark.width && x + width > mark.x);
  const isFree = over.every(({ y, height }) => y >= bottom || y + height <= top);
  if (isFree && top >= 0 && bottom <= heightOfPage) {
    return 0;
  }
  const above = Math.min(heightOfPage, ...over.map(({ y }) => y));
  const below = Math.max(0, ...over.map(({ y, height }) => y + height));
  const [from, to] = above >= heightOfPage - below ? [0, above] : [below, heightOfPage];
  if (to - from < leastFree) {
    return 0;
  }
  const isHigher = mark.height > to - from - leastFree;
  return Math.round(isHigher ? top - from - leastFree / 2 : (top + bottom - from - to) / 2);
}
