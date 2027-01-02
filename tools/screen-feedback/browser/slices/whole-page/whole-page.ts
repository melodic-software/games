import { make, type OwnIcon } from "@melodic-software/design-system";

import { asControl } from "../../controls.ts";
import { quietButton } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { commentOnPage } from "../../surface/describe.ts";

const page: OwnIcon = {
  name: "whole-page",
  lines: "M3 1.8h10v12.4H3zM5.3 4.6h5.4v3.7H8.4l-1.6 1.5V8.3H5.3z",
};

const wholePageKey: PanelSlice<"useTool"> = ({ drafts, session }) => {
  const comment = (): void => {
    session.useTool(undefined);
    drafts.begin({ item: commentOnPage() });
  };
  const node = quietButton(
    {
      words: "",
      icon: page,
      name: word("wholePage.name"),
      help: word("wholePage.help"),
      letter: "N",
    },
    comment,
  );
  node.append(make("span", { class: "tool-words" }, word("wholePage.name")));
  return [
    { node: asControl("wholePage", node), place: "tools", show: () => undefined },
    {
      place: "context-menu",
      about: ["page"],
      section: "open",
      nameOf: () => word("menu.page"),
      actionsOn: () => [
        { words: word("wholePage.name"), help: word("wholePage.help"), choose: comment },
      ],
    },
  ];
};

export const wholePage: PanelSlice<"useTool"> = Object.assign(wholePageKey, {
  settings: ["controls.wholePage"] as const,
});
