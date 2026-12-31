import { cornersOf, type Drawing, pathOfDrawing } from "#core/shapes.ts";
import { isClick, type Stroke } from "#core/sides.ts";

import type { Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { describe, describeDrawing, describeWords } from "../../surface/describe.ts";

const rectangle = ([first, ...others]: Stroke): Drawing => ({
  kind: "rectangle",
  points: cornersOf(first, others.at(-1) ?? first),
});

export const point: Tool = {
  name: "point",
  icon: "spot",
  title: word("tool.point"),
  help: word("tool.pointHelp"),
  takesClick: true,
  makesBox: true,
  draw: (stroke) => (isClick(stroke) ? "" : pathOfDrawing(rectangle(stroke))),
  mark(stroke, first, host) {
    return {
      target: isClick(stroke)
        ? describe(first, stroke[0])
        : describeDrawing(rectangle(stroke), host),
    };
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
