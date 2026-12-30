import { pathOf, simplified } from "#core/shapes.ts";

import type { Tool } from "../../slice.ts";
import { describeDrawing } from "../../surface/describe.ts";
import { boxAround } from "../../surface/look-at.ts";

/** Draws a free line around or across something. */
export const pen: Tool = {
  name: "pen",
  icon: { name: "pen", lines: "M3 13l.8-3.2L10.6 3 13 5.4l-6.8 6.8zM9 4.6 11.4 7" },
  takesClick: false,
  draw: (stroke) => pathOf(stroke),
  mark(stroke, _first, host) {
    const drawing = { points: simplified(stroke), isClosed: false };
    return { target: describeDrawing(drawing, boxAround(stroke), host) };
  },
};
