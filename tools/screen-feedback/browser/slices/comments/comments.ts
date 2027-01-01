import { make } from "@melodic-software/design-system";

import { partsInside } from "../../parts-inside.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

const styles = new URL("./comments.css", import.meta.url).href;

const commentsWith =
  (slices: readonly PanelSlice[]): PanelSlice =>
  (desk) => {
    desk.screen.wear(styles);
    let count = 0;
    const { atHead, nodes, others, show } = partsInside(slices, {
      ...desk,
      listed(all) {
        count = all.length;
        desk.listed(all);
      },
    });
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
        count: () => count,
        show,
      },
      ...others,
    ];
  };

export const comments = (slices: readonly PanelSlice[]): PanelSlice =>
  Object.assign(commentsWith(slices), { inside: slices, settings: ["controls.comments"] as const });
