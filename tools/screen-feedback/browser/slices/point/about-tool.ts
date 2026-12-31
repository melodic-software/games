import type { Tool } from "../../slice.ts";
import { point } from "./point.ts";

const { begin: _words, ...click } = point;

export const aboutTool: Tool = { ...click, name: "aboutTool", icon: "comment", takesTool: true };
