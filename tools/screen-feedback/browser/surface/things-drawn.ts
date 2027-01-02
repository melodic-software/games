import { isOrigin, type Mark } from "../../core/compose.ts";
import type { Target } from "../../core/generated/feedback-log.ts";
import { objectNamed, readSelectors } from "../../core/selectors.ts";
import { type Box, boxAround, cornersOf, type Point, type Shape } from "../../core/shapes.ts";
import type { DrawnThing } from "../adapters/check-handed-over.ts";
import type { ObjectsHere } from "../adapters/hear-adapter.ts";
import { elementAt } from "./describe.ts";
import { seenBoxOf } from "./things.ts";

export const thingDrawnAt = (things: ObjectsHere, element: Element, point: Point) =>
  element.matches("canvas") ? things.hitTest(point) : undefined;

export const withThing = (mark: Mark, { name, anchor }: DrawnThing): Mark => ({
  ...mark,
  target: { ...mark.target, "sf:covers": [objectNamed({ name, anchor })] },
});

const mostPointsAsked = 12;
function someOf(points: readonly Point[]): readonly Point[] {
  const step = Math.max(1, (points.length - 1) / (mostPointsAsked - 1));
  return points.filter((_, index) => Math.round(Math.round(index / step) * step) === index);
}
const shares = [0.25, 0.5, 0.75];
function pointsWithin(points: readonly Point[]): readonly Point[] {
  const { x, y, width, height } = boxAround(points);
  return shares.flatMap((across) =>
    shares.map((down) => ({ x: Math.round(x + across * width), y: Math.round(y + down * height) })),
  );
}
const isInside = ({ points, size }: Shape): boolean =>
  points.every(({ x, y }) => x >= 0 && y >= 0 && x <= size.width && y <= size.height);
const wasAt = ({ x, y, width, height }: Box): Pick<Shape, "kind" | "points"> =>
  width === 0 && height === 0
    ? { kind: "point", points: [{ x, y }] }
    : { kind: "rectangle", points: cornersOf({ x, y }, { x: x + width, y: y + height }) };

function onThings<Place extends Pick<Target, "selector" | "sf:covers">>(
  place: Place,
  things: ObjectsHere,
): Place {
  const { path, shape } = readSelectors(place.selector);
  const element = path === undefined ? null : elementAt(path);
  if (!shape || !element?.matches("canvas") || !isInside(shape)) {
    return place;
  }
  const { x: left, y: top } = seenBoxOf(element);
  const objectsAt = (points: readonly Point[]) =>
    points.flatMap(({ x, y }) => {
      const hit = things.hitTest({ x: left + x, y: top + y });
      const now = hit && things.getByName({ name: hit.name, anchor: hit.anchor });
      const was = now && wasAt({ ...now.box, x: now.box.x - left, y: now.box.y - top });
      return hit && was
        ? [objectNamed({ name: hit.name, anchor: hit.anchor, was: { ...was, size: shape.size } })]
        : [];
    });
  const own = someOf(shape.points);
  const found = objectsAt(own);
  const isBeside = found.length < own.length && shape.kind !== "point";
  const [first, ...others] = new Map(
    [...found, ...(isBeside ? objectsAt(pointsWithin(shape.points)) : [])].map((one) => [
      JSON.stringify(one),
      one,
    ]),
  ).values();
  return first ? { ...place, "sf:covers": [first, ...others] } : place;
}
/** What is drawn on a canvas keeps which objects are under its points, and moves along with them. */
export const withThings = ({ target, about, ...mark }: Mark, things: ObjectsHere): Mark => ({
  ...mark,
  target: onThings(target, things),
  ...(about && { about: isOrigin(about) ? onThings(about, things) : about }),
});

interface Clicked {
  readonly element: Element;
  readonly point: Point;
}
export function withThingAt(mark: Mark, things: ObjectsHere, { element, point }: Clicked): Mark {
  const thing = thingDrawnAt(things, element, point);
  return thing ? withThing(mark, thing) : mark;
}
