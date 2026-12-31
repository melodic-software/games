import { icon, quietKey } from "@melodic-software/design-system";

import type { Values } from "#core/settings.ts";

import type { PanelSlice } from "../../slice.ts";
import { hidden, seen } from "../../state-icons.ts";
import { word } from "../../strings.ts";

export const marks: PanelSlice = ({ session }) => {
  let now: Values["marks"] = "open";
  let before: Values["marks"] = "open";
  let count: number | undefined;
  const set = (next: Values["marks"]): void =>
    void session.set("marks", next).catch(() => undefined);
  const node = quietKey({ words: "" }, () => set(now === "none" ? before : "none"));

  function draw(isHidden: boolean): void {
    const name = word(isHidden ? "marks.show" : "marks.hide");
    if (node.title !== name) {
      node.title = name;
      node.ariaLabel = name;
      node.replaceChildren(icon(isHidden ? hidden : seen));
    }
  }
  return {
    node,
    place: "tools",
    show({ comments, settings }) {
      ({ marks: now } = settings.now);
      const ownCount = [...comments.values()].filter(({ thread }) => !thread).length;
      if (now !== "none") {
        before = now;
      } else if (count !== undefined && ownCount > count) {
        set(before);
      }
      count = ownCount;
      node.disabled = comments.size === 0;
      draw(now === "none");
    },
  };
};
