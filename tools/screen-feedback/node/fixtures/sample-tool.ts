import type { Tool } from "../../browser/slice.ts";
import { describeDrawing } from "../../browser/surface/describe.ts";
import { cornersOf, type Drawing, pathOfDrawing } from "../../core/shapes.ts";
import type { Stroke } from "../../core/sides.ts";

const boxOf = ([first, ...others]: Stroke): Drawing => ({
  kind: "rectangle",
  points: cornersOf(first, others.at(-1) ?? first),
});

export const sampleTool: Tool = {
  name: "sample",
  icon: "spot",
  title: "Sample tool",
  help: "A tool that only a test adds",
  takesClick: false,
  makesBox: true,
  draw: (stroke) => pathOfDrawing(boxOf(stroke)),
  mark: (stroke, _first, host) => ({ target: describeDrawing(boxOf(stroke), host) }),
};
