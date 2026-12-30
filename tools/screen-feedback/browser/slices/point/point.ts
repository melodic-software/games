import { cornersOf, type Point, pathOf } from "#core/shapes.ts";

import { isClick, type Stroke, type Tool } from "../../slice.ts";
import { describe, describeDrawing, describeWords } from "../../surface/describe.ts";
import { boxAround } from "../../surface/look-at.ts";

const rectangle = ([first, ...others]: Stroke): Point[] => cornersOf(first, others.at(-1) ?? first);

/** A click takes a thing, a drag a rectangle, and words that are selected already are taken at once. */
export const point: Tool = {
  name: "point",
  icon: "spot",
  takesClick: true,
  draw: (stroke) => (isClick(stroke) ? "" : pathOf(rectangle(stroke), true)),
  mark(stroke, first, host) {
    if (isClick(stroke)) {
      return { target: describe(first, stroke[0]) };
    }
    const points = rectangle(stroke);
    const drawing = { points, isClosed: true };
    return { target: describeDrawing(drawing, boxAround(points), host) };
  },
  begin() {
    const selection = getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return undefined;
    }
    const target = describeWords(selection.getRangeAt(0));
    if (target) {
      selection.removeAllRanges();
    }
    return target && { target };
  },
};
