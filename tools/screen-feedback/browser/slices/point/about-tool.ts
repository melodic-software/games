import type { Tool } from "../../slice.ts";
import { point } from "./point.ts";

const { begin: _words, ...click } = point;

/** Point, which now also takes the parts of the tool itself. */
export const aboutTool: Tool = { ...click, name: "aboutTool", icon: "comment", takesTool: true };
