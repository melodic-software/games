import { make } from "@melodic-software/design-system";

import type { PanelPart, PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

export const comments =
  (slices: readonly PanelSlice[]): PanelSlice =>
  (desk) => {
    const parts = slices.flatMap((slice) => slice(desk));
    const isInside = (part: (typeof parts)[number]): part is PanelPart => part.place === "body";
    const inside = parts.filter(isInside);
    return [
      {
        node: make("div", { class: "comments" }, ...inside.map(({ node }) => node)),
        place: "window",
        name: "comments",
        icon: "comment",
        title: word("comments.title"),
        help: word("comments.help"),
        atFirst: "open",
        show(view) {
          for (const part of inside) {
            part.show(view);
          }
        },
      },
      ...parts.filter((part) => !isInside(part)),
    ];
  };
