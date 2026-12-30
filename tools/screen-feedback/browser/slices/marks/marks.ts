import { icon, type OwnIcon, quietKey } from "@melodic-software/design-system";

import type { Values } from "#core/settings.ts";

import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

const eye = "M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8M8 6.2a1.8 1.8 0 1 0 0 3.6";
const seen: OwnIcon = { name: "seen", lines: `${eye} 1.8 1.8 0 0 0 0-3.6` };
const hidden: OwnIcon = { name: "hidden", lines: `${seen.lines}M3 13 13 3` };

/** One key that hides all marks, and shows again what was there before. */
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
        // Why: a person who has just made a mark wants to see it, with the others around it.
        set(before);
      }
      count = ownCount;
      node.hidden = comments.size === 0;
      draw(now === "none");
    },
  };
};
