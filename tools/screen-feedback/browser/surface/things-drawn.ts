import type { Mark } from "../../core/compose.ts";
import { objectNamed } from "../../core/selectors.ts";
import type { Point } from "../../core/shapes.ts";
import type { DrawnThing } from "../adapters/check-handed-over.ts";
import type { ObjectsHere } from "../adapters/hear-adapter.ts";

export const thingDrawnAt = (things: ObjectsHere, element: Element, point: Point) =>
  element.matches("canvas") ? things.hitTest(point) : undefined;

export const withThing = (mark: Mark, { name, anchor }: DrawnThing): Mark => ({
  ...mark,
  target: { ...mark.target, "sf:covers": [objectNamed(name, anchor)] },
});
