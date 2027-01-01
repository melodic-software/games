import { setLatched } from "@melodic-software/design-system";

import { hasMark } from "#core/compose.ts";
import type { Values } from "#core/settings.ts";

import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { seen } from "../../state-icons.ts";
import { word } from "../../strings.ts";

export const marks: PanelSlice<"set"> = ({ session }) => {
  let now: Values["marks"] = "open";
  let before: Values["marks"] = "open";
  let known: number | undefined;
  const set = (next: Values["marks"]): void =>
    void session.set("marks", next).catch(() => undefined);
  const node = quietKey(
    {
      words: "",
      icon: seen,
      name: word("marks.show"),
      help: word("marks.showHelp"),
      class: "at-end",
    },
    () => set(now === "none" ? before : "none"),
  );
  return {
    node,
    place: "tools",
    show({ comments, settings }) {
      ({ marks: now } = settings.now);
      const marked = [...comments.values()].filter(
        ({ thread, comment }) => !thread && hasMark(comment),
      ).length;
      if (now !== "none") {
        before = now;
      } else if (known !== undefined && marked > known) {
        set(before);
      }
      known = marked;
      node.disabled = comments.size === 0;
      setLatched(node, now !== "none");
    },
  };
};
