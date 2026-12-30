import { cornersOf, type Point, pathOf } from "#core/shapes.ts";

import { isClick, type Stroke, type Tool } from "../../slice.ts";
import { describe, describeDrawing, describeWords } from "../../surface/describe.ts";
import { boxAround } from "../../surface/look-at.ts";
import { thingAt } from "../../surface/things.ts";

const rectangle = ([first, ...others]: Stroke): Point[] => cornersOf(first, others.at(-1) ?? first);

/** A click takes a thing, a drag a rectangle, and words that are selected already are taken at once. */
export const point: Tool = {
  name: "point",
  icon: "spot",
  takesClick: true,
  draw: (stroke) => (isClick(stroke) ? "" : pathOf(rectangle(stroke), true)),
  mark(stroke, host) {
    const [first] = stroke;
    if (isClick(stroke)) {
      const thing = thingAt(first, host);
      return thing && { spot: describe(thing, first) };
    }
    const points = rectangle(stroke);
    const drawing = { points, isClosed: true };
    return { spot: describeDrawing(drawing, boxAround(points), host) };
  },
  begin() {
    const selection = getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return undefined;
    }
    const spot = describeWords(selection.getRangeAt(0));
    if (spot) {
      selection.removeAllRanges();
    }
    return spot && { spot };
  },
};
