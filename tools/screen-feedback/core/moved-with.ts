import type { Point } from "./shapes.ts";

/** A place on something that moved: where it was, and where it is now. */
export interface Moved {
  readonly was: Point;
  readonly now: Point;
}
const mean = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
  y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
});
const minus = (one: Point, other: Point): Point => ({ x: one.x - other.x, y: one.y - other.y });
const plus = (one: Point, other: Point): Point => ({ x: one.x + other.x, y: one.y + other.y });
const turned = ({ x, y }: Point, by: Point): Point => ({
  x: x * by.x - y * by.y,
  y: x * by.y + y * by.x,
});
const scaled = ({ x, y }: Point, by: number): Point => ({ x: x * by, y: y * by });

function bestFit(places: readonly Moved[]): (point: Point) => Point {
  const [was, now] = [mean(places.map((one) => one.was)), mean(places.map((one) => one.now))];
  const apart = places.map((one) => [minus(one.was, was), minus(one.now, now)] as const);
  const size = apart.reduce((sum, [{ x, y }]) => sum + x ** 2 + y ** 2, 0);
  const turn = apart.map(([{ x, y }, to]) => turned(to, { x, y: -y })).reduce(plus, { x: 0, y: 0 });
  const by = size === 0 ? { x: 1, y: 0 } : scaled(turn, 1 / size);
  return (point) => plus(now, turned(minus(point, was), by));
}

/**
 * Moves points along with the places that are known. A point on such a place goes exactly with it.
 * Others go with the whole, corrected by what the places near them do differently, as in perspective.
 */
export function movedWith(
  points: readonly Point[],
  places: readonly [Moved, ...Moved[]],
): readonly Point[] {
  const move = bestFit(places);
  return points.map((point) => {
    const known = places.find(({ was }) => was.x === point.x && was.y === point.y);
    if (known) {
      return known.now;
    }
    const near = places.map(({ was, now }) => ({
      weight: 1 / ((was.x - point.x) ** 2 + (was.y - point.y) ** 2),
      off: minus(now, move(was)),
    }));
    const all = near.reduce((sum, { weight }) => sum + weight, 0);
    return near.map(({ weight, off }) => scaled(off, weight / all)).reduce(plus, move(point));
  });
}
