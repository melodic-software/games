import { quietButton } from "../../keys.ts";
import type { PanelSlice, Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { point } from "./point.ts";

const { begin: _words, inPageMenu: _here, ...click } = point;

export const aboutTool: Tool = {
  ...click,
  name: "aboutTool",
  icon: "comment",
  title: word("tool.aboutTool"),
  help: word("tool.aboutToolHelp"),
  hasKeyElsewhere: true,
  takesTool: true,
};

export const aboutToolKey: PanelSlice<"useTool"> = ({ session, openWindow }) => ({
  node: quietButton({ words: aboutTool.title, icon: aboutTool.icon, help: aboutTool.help }, () => {
    openWindow();
    session.useTool(aboutTool.name);
  }),
  place: "body",
  show: () => undefined,
});
