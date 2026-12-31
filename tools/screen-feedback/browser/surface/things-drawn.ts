import type { Mark } from "../../core/compose.ts";
import type { Target } from "../../core/generated/feedback-log.ts";
import { coveredParts } from "../../core/own-targets.ts";
import type { Point } from "../../core/shapes.ts";
import type { Thing, Things } from "../place.ts";

const draws = (element: Element): boolean => element.matches("canvas");

export const thingDrawnAt = (things: Things, element: Element, point: Point): Thing | undefined =>
  draws(element) ? things.at(point) : undefined;

export const withThing = (mark: Mark, { name }: Thing): Mark => ({
  ...mark,
  target: { ...mark.target, "sf:covers": [name] },
});

export const nameOfThingOn = (
  element: Element,
  marked: Pick<Target, "sf:covers">,
): string | undefined => (draws(element) ? coveredParts(marked)[0] : undefined);
