import type { Contribution, Desk, PanelPart, PanelSlice, View } from "./slice.ts";

const isInside = (part: Contribution): part is PanelPart => part.place === "body";

export function partsInside(slices: readonly PanelSlice[], desk: Desk) {
  const parts = slices.flatMap((slice) => slice(desk));
  const inside = parts.filter(isInside);
  return {
    nodes: inside.map(({ node }) => node),
    others: parts.filter((part) => !isInside(part)),
    show(view: View): void {
      for (const part of inside) {
        part.show(view);
      }
    },
  };
}
