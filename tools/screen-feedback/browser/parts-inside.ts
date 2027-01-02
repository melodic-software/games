import type { ContextActions, Contribution, Desk, PanelPart, PanelSlice, View } from "./slice.ts";

const isInside = (part: Contribution | ContextActions): part is PanelPart =>
  part.place === "first" || part.place === "body" || part.place === "header";

export function partsInside(slices: readonly PanelSlice[], desk: Desk) {
  const parts = slices.flatMap((slice) => slice(desk));
  const inside = parts.filter(isInside);
  const nodesAt = (wanted: PanelPart["place"]): HTMLElement[] =>
    inside.filter(({ place }) => place === wanted).map(({ node }) => node);
  return {
    atHead: nodesAt("header"),
    first: nodesAt("first"),
    nodes: nodesAt("body"),
    others: parts.filter((part) => !isInside(part)),
    show(view: View): void {
      for (const part of inside) {
        part.show(view);
      }
    },
  };
}
