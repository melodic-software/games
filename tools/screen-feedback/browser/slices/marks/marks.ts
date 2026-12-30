import { type OwnIcon, quietKey } from "@melodic-software/design-system";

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
  const hide = quietKey({ words: "", icon: seen, name: word("marks.hide") }, () => set("none"));
  const show = quietKey({ words: "", icon: hidden, name: word("marks.show") }, () => set(before));
  const node = document.createElement("div");
  node.append(hide, show);
  return {
    node,
    place: "tools",
    show({ comments, settings }) {
      ({ marks: now } = settings.now);
      if (now !== "none") {
        before = now;
      } else if (count !== undefined && comments.size > count) {
        // Why: a person who has just made a mark wants to see it, with the others around it.
        set(before);
      }
      count = comments.size;
      node.hidden = count === 0;
      hide.hidden = now === "none";
      show.hidden = now !== "none";
    },
  };
};
