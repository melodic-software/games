import { pathOfDrawing } from "#core/shapes.ts";
import { drawingAcross } from "#core/sides.ts";

import type { Tool, ToolGroup } from "../../slice.ts";
import { word } from "../../strings.ts";
import { describeDrawing } from "../../surface/describe.ts";

const shapes: ToolGroup = { title: word("tool.shapes"), others: word("tool.otherShapes") };

const shape = (
  kind: "rectangle" | "ellipse",
  about: Pick<Tool, "icon" | "title" | "help" | "letter">,
): Tool => ({
  ...about,
  name: kind,
  group: shapes,
  takesClick: false,
  makesBox: true,
  draw: (stroke) => pathOfDrawing(drawingAcross(kind, stroke)),
  mark: (stroke, _first, host) => ({ target: describeDrawing(drawingAcross(kind, stroke), host) }),
});

export const rectangle = shape("rectangle", {
  icon: { name: "rectangle", lines: "M2.5 4h11v8h-11z" },
  title: word("tool.rectangle"),
  help: word("tool.rectangleHelp"),
  letter: "R",
});
export const ellipse = shape("ellipse", {
  icon: { name: "ellipse", lines: "M8 3.500a6 4.500 0 1 0 0 9 6 4.500 0 0 0 0-9" },
  title: word("tool.ellipse"),
  help: word("tool.ellipseHelp"),
  letter: "O",
});
