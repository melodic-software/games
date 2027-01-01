import { make } from "@melodic-software/design-system";

import { partsInside } from "../../parts-inside.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

export const comments =
  (slices: readonly PanelSlice[]): PanelSlice =>
  (desk) => {
    const { atHead, nodes, others, show } = partsInside(slices, desk);
    return [
      {
        node: make("div", { class: "comments" }, ...nodes),
        place: "window",
        name: "comments",
        icon: "comment",
        title: word("comments.title"),
        help: word("comments.help"),
        letter: "C",
        atFirst: "open",
        share: 32,
        atHead,
        show,
      },
      ...others,
    ];
  };
