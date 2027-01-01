import { pathOf, simplified } from "#core/shapes.ts";

import type { Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { describeDrawing } from "../../surface/describe.ts";

export const pen: Tool = {
  name: "pen",
  icon: { name: "pen", lines: "M3 13l.8-3.2L10.6 3 13 5.4l-6.8 6.8zM9 4.6 11.4 7" },
  title: word("tool.pen"),
  help: word("tool.penHelp"),
  letter: "D",
  takesClick: false,
  makesBox: false,
  draw: (stroke) => pathOf(stroke),
  mark: (stroke, _first, host) => ({
    target: describeDrawing({ kind: "drawing", points: simplified(stroke) }, host),
  }),
};
