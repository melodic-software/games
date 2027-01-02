import { pathOfDrawing } from "#core/shapes.ts";
import { drawingAcross, isClick } from "#core/sides.ts";

import type { Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { describe, describeDrawing, describeWords } from "../../surface/describe.ts";

export const point: Tool = {
  name: "point",
  icon: "spot",
  title: word("tool.point"),
  help: word("tool.pointHelp"),
  letter: "P",
  inPageMenu: { words: word("menu.commentHere"), help: word("menu.commentHereHelp") },
  takesClick: true,
  makesBox: true,
  draw: (stroke) => (isClick(stroke) ? "" : pathOfDrawing(drawingAcross("rectangle", stroke))),
  mark(stroke, first, host) {
    return {
      target: isClick(stroke)
        ? describe(first, stroke[0])
        : describeDrawing(drawingAcross("rectangle", stroke), host),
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
