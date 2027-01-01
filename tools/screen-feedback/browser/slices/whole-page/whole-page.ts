import { make, type OwnIcon } from "@melodic-software/design-system";

import { newComment, newIdAlsoOnPlainHttp } from "#core/annotation.ts";

import { asControl } from "../../controls.ts";
import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { urlHere } from "../../surface/describe.ts";

const page: OwnIcon = {
  name: "whole-page",
  lines: "M3 1.8h10v12.4H3zM5.3 4.6h5.4v3.7H8.4l-1.6 1.5V8.3H5.3z",
};

const wholePageKey: PanelSlice<"useTool"> = ({ drafts, session }) => {
  const node = quietKey(
    { words: "", icon: page, name: word("wholePage.name"), help: word("wholePage.help") },
    () => {
      session.useTool(undefined);
      const about = {
        type: "SpecificResource",
        id: newIdAlsoOnPlainHttp(),
        source: urlHere(),
      } as const;
      drafts.begin({ item: newComment(about) });
    },
  );
  node.append(make("span", { class: "tool-words" }, word("wholePage.name")));
  return { node: asControl("wholePage", node), place: "tools", show: () => undefined };
};
export const wholePage: PanelSlice<"useTool"> = Object.assign(wholePageKey, {
  settings: ["controls.wholePage"] as const,
});
