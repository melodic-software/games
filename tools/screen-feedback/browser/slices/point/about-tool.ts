import type { Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { point } from "./point.ts";

const { begin: _words, ...click } = point;

export const aboutTool: Tool = {
  ...click,
  name: "aboutTool",
  icon: "comment",
  title: word("tool.aboutTool"),
  help: word("tool.aboutToolHelp"),
  hasKeyElsewhere: true,
  takesTool: true,
};
