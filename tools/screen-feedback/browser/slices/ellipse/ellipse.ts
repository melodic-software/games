import { cornersOf, type Drawing, pathOfDrawing } from "#core/shapes.ts";
import type { Stroke } from "#core/sides.ts";

import type { Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { describeDrawing } from "../../surface/describe.ts";

const ellipseIn = ([first, ...others]: Stroke): Drawing => ({
  kind: "ellipse",
  points: cornersOf(first, others.at(-1) ?? first),
});

export const ellipse: Tool = {
  name: "ellipse",
  icon: { name: "ellipse", lines: "M8 3.500a6 4.500 0 1 0 0 9 6 4.500 0 0 0 0-9" },
  title: word("tool.ellipse"),
  help: word("tool.ellipseHelp"),
  takesClick: false,
  makesBox: true,
  draw: (stroke) => pathOfDrawing(ellipseIn(stroke)),
  mark: (stroke, _first, host) => ({ target: describeDrawing(ellipseIn(stroke), host) }),
};
